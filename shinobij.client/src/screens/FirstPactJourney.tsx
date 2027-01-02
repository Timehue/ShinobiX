import { HABITATS, habitatHomecoming, hasCompleteWildlifeJournal } from '../../../shared/first-pact-wildlife';
import {journeyTab} from '../lib/journey-tab';
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cacheDynamicImport, lazyWithRetry, retryDynamicImport } from '../lib/lazyWithRetry';
import type { Character } from '../types/character';
import { readStarterWorldModel } from '../../../shared/player-model-ref';
import type { CreatorEvent } from '../types/vn';
import { TriggeredVisualNovel } from '../components/TriggeredVisualNovel';
import { recoverShowdownSession, submitShowdownTurn, forfeitFirstPactShowdown, type ShowdownStateView } from '../lib/pet-showdown-api';
import { type FirstPactProgress } from '../../../shared/first-pact-contract';
import { FIRST_PACT_MIN_LEVEL } from '../../../shared/first-pact-entry';
import { journeyDrill } from '../../../shared/first-pact-drills';
import { sivKitchenGreeting, TOWN_ERRANDS, TOWN_WORKERS } from '../../../shared/first-pact-town-errands';
import { petScenicPortraitImage } from '../lib/pet-scenic-portrait';
import { petVisualId } from '../data/pet-evolutions';
import { journeyPetArt, journeyPets, journeySpecies } from './first-pact/journey-follower';
import { fieldArt, fieldNoteProgress } from '../../../shared/first-pact-journey';
import { journeyBattlePlace, journeyGroundSound } from '../lib/journey-battle-place';
import { PET_SCENIC_PORTRAITS } from '../lib/pet-portrait-assets.generated';
import { JOURNEY_PARTY_SIZE, JOURNEY_ROADS, JOURNEY_ROUNDS, JOURNEY_STANDARD_BASE_BONUS_PERCENT, WICK_HOLLOW_COPY, earnedJourneyLevel, encounterGreeting, encounterLines, fenFirstDue, hasAllJourneyNotes, journeyBattleFormat, journeyEncounter, journeyHasSeal, journeyOpponentCount, validJourneyPartySize, journeyMayFight, journeyFightLockReason, journeyRoadNote, keeperMemory, resolveJourneyParty, winningJourneyExperience, type JourneyChoice, type JourneyProgress } from '../../../shared/first-pact-journey';
import { journeyTrainingLimit, wildLevelForecast, type JourneyExperience } from '../../../shared/first-pact-experience';
import { groveWildLevel, wildSlotLevel } from '../../../shared/first-pact-wild-levels';
import { JourneyWinPreview } from './first-pact/JourneyExperience';
import { HALF_HEALTH_LINE, boutHealth, firstHurt, healthNote, hurtPercent } from './first-pact/journey-health';
import { PactStamp } from './first-pact/JourneyInsignia';
import { fieldCompanionHome, frontierWayOpen, journeyAmbush, journeyArea, journeyWindowScene, offeredJourneyDrill, siteAvailable, siteEncounter, siteLockText, waitingFieldRecruit, openSill, walkingExitTile, type JourneySite } from '../../../shared/first-pact-journey-world';
import sceneBookUrl from '../../../shared/first-pact-scenes.json?url&no-inline';
import JourneyMap from './first-pact/JourneyMap';
import { JourneyCurtain, type Curtain } from './first-pact/JourneyCurtain';
import { JourneyTalk } from './first-pact/JourneyTalk';
import { talkFace, talkPlan, topicPlan, type TalkChoice, type TalkTopic } from './first-pact/journey-talk';
import { journeyEntrance } from './first-pact/journey-entrance';
import { journeyFigure } from './first-pact/journey-figures';
import { useJourneyStorage } from './first-pact/journey-storage';
import type { WayScene } from './first-pact/journey-ways';
import { worldStandingFigureUrl } from '../../../shared/world-standing-figure';
import { FRONTIER_ART } from '../../../shared/first-pact-frontier';
import { barterOffers } from '../../../shared/first-pact-barter';
import { JourneyAtlas } from './first-pact/JourneyAtlas';
import { closestPartyBowls, encounterSite, localAtlasMark, nextJourneyStop, readAtlasMark, rematchDestination, townErrandLead, wildlifeReferral } from './first-pact/journey-directions';
import { JourneyMenu, JourneyGuide, JourneyOptions, type MenuPage } from './first-pact/JourneyMenu';
import { JourneySpriteView, useJourneyOptions } from './first-pact/use-journey-options';
import { JourneySupplies } from './first-pact/JourneySupplies';
import { useJourneyOrder } from './first-pact/use-journey-order';
import { journeySealCount } from './first-pact/journey-supplies';
import { handleJourneyDuelKey, handleJourneySheetKey, handleJourneyStoryKey } from './first-pact/journey-controls';
import { playPetSfx } from '../lib/pet-sfx';
import { JourneyErrandLead, JourneyPartnerAtBowls, JourneyPartnerOffer, JourneyRouteBook } from './first-pact/JourneyRouteBook';
import { JourneyFieldKeepsake } from './first-pact/JourneyFieldNotes';
import { FenWildlifeJournal, JourneyHabitatVisit } from './first-pact/JourneyHabitatVisit';
import { JourneyFrontierTalk } from './first-pact/JourneyFrontier';
import { frontierTouch, requestReward, type FrontierTouch } from '../../../shared/first-pact-requests';
import { JourneyDesk } from './first-pact/JourneyDesk';
import { JourneyBattleGrowth, JourneyWildGrowth, JourneyTrainingLevels, JourneyTrainingRecord } from './first-pact/JourneyTrainingRecord';
import { JourneyTrainingBench } from './first-pact/JourneyTrainingBench';
import { JourneyCompanions } from './first-pact/JourneyCompanions';
import { JourneyCampBook } from './first-pact/JourneyCampBook';
import { PlaceSign, RoadTitle, TravelerCard } from './first-pact/JourneyCard';
import type { FieldLedger } from './first-pact/JourneyRecords';
import { useJourneySky } from './first-pact/JourneySky';
import { setBackgroundMusicRegion } from '../lib/background-music';
import type { JourneyCompanionRecord } from '../../../shared/first-pact-journey';
import { exhibitionOf, hasPactProgress, type FirstPactExhibitionView } from '../lib/first-pact-api';
import { timedJsonPostInit } from '../lib/json-post-init';
import { hasBattle, hasPlayerSave } from '../lib/showdown-response';
import { isRealtimeConnected, onRoadRoster } from '../lib/presence-socket';
import { playGameSfx, primeGameAudio, startGameAmbience, stopGameAmbience, type GameAmbienceCue } from '../lib/game-audio';
import type { RoadRoster } from '../../../shared/first-pact-travelers';
import { usePriorityNativeModal } from '../lib/use-priority-native-modal';
import './first-pact/Journey.css';
import './first-pact/JourneyField.css';
import './first-pact/JourneyBook.css';
import './first-pact/JourneyParty.css';
import './first-pact/JourneyOrders.css';
import './first-pact/JourneyWild.css';

const loadShowdown=cacheDynamicImport(()=>import('../components/PetShowdownBattle').then(m=>({default:m.PetShowdownBattle})));
const Showdown=lazyWithRetry(loadShowdown);
const LiveArena=lazy(()=>import('../components/PetTacticsArena').then(m=>({default:m.PetTacticsArena})));
const DrillArena=lazyWithRetry(()=>import('./first-pact/JourneyDrill'));
type Props={character:Character;sharedImages:Record<string,string>;onExit:()=>void;onHospital?:()=>void;onWorldOpponent?:(name:string)=>Promise<void>;onBattleActiveChange?:(active:boolean)=>void;
    canVisitHouse?:boolean; visit?:(destination:'home'|'pets'|'sunscarFestival'|'villageHome')=>boolean;
    onFullscreenActiveChange?:(active:boolean)=>void;onVersionedCharacter?:(c:Character,version:number)=>boolean};
type FieldBinding={token:string;pet:import('../types/pet').Pet};
import { WildPetBinding, warmWildPetBinding } from '../lib/wild-pet-binding-loader';
import {GROVE_AREA} from '../../../shared/first-pact-grove';
import {wildTitle} from '../../../shared/first-pact-sky';
import {wildSpeciesName} from '../../../shared/first-pact-meadows';
type Reply={binding?:FieldBinding|null;progress:FirstPactProgress;journeyChoices:JourneyChoice[];character?:Character;_saveVersion?:number;roster?:RoadRoster;exhibition?:FirstPactExhibitionView;previousBattle?:string;
    invitation?:{from:string;expires:number}|null;sparRoom?:string|null;groveDay?:string;meadowDay?:string;grantedSeals?:number};
type Panel=MenuPage|'menu'|'world'|'keepsake'|'party'|'formation'|'talk'|'rest'|'desk'|'growth'|'traveler';
const titleCase=(s:string)=>s[0].toUpperCase()+s.slice(1);
const COUNT=['none','one','two','three','four','five','six'];
/** The encounter this place starts right now, or nothing when it only talks. */
function openFight(site:JourneySite,j:JourneyProgress){
    const e=journeyEncounter(siteEncounter(site,j)??'');
    return e&&siteAvailable(site,j)&&journeyMayFight(j,e)&&
        (!j.cleared.includes(e.id)||['road','spur','round','trail'].includes(e.kind))?e:undefined;
}
/** A door into another place dims the view. The road stays shut, and lit, while Fen waits for his bout. */
const leadsAway=(site:JourneySite,j:JourneyProgress)=>!!site.target&&site.target.area!==j.position.area
    &&!(j.position.area==='home-bank'&&site.target.area.endsWith('-road')&&fenFirstDue(j));
function touchReply(touch:FrontierTouch){
    if(touch.kind==='offer')return 'Request taken · '+touch.request.name+' · '+touch.request.steps[0].hint;
    if(touch.kind==='find')return touch.gives==='meal'?'A trail meal is in your camp supplies.':'A paper charm is in your camp supplies.';
    if(touch.kind!=='step')return '';
    const {request:r,step}=touch;
    return touch.last?'Request complete · '+r.name+' · '+requestReward(r)
        :(step.kind==='talk'?'':step.text+' ')+(r.steps[r.steps.indexOf(step)+1]?.hint??'');
}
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
const crossingUnavailable='The crossing could not be reached. Try again.';
const recordMissing='The journey record is incomplete. Retry the crossing.';
function currentTravelers(roster:RoadRoster|undefined,area:string|undefined):roster is RoadRoster{
    if(!roster||roster.area!==area||!Array.isArray(roster.travelers))return false;
    const map=journeyArea(roster.area);
    return !!map&&roster.travelers.every(t=>typeof t?.name==='string'&&!!t.name.trim()&&typeof t.busy==='boolean'
        &&Number.isInteger(t.x)&&t.x>=0&&t.x<map.width&&Number.isInteger(t.y)&&t.y>=0&&t.y<map.height);
}
function validInvitation(invite:Reply['invitation']){
    return invite===null||!!invite&&typeof invite.from==='string'&&!!invite.from.trim()&&Number.isSafeInteger(invite.expires);
}
/** These answer with their own record, not with the journey. */
const RECORD_ACTIONS=['journey-leave','journey-heartbeat','journey-companions','journey-records'];
async function request<T>(url:string,body:Record<string,unknown>):Promise<T>{
    const r=await fetch(url,timedJsonPostInit(body));
    const data=await r.json().catch(()=>null);
    const action=body.action;
    if(!r.ok||!data||data.ok===false||data.error)throw new Error(typeof data?.error==='string' ? data.error : crossingUnavailable);
    if(action==='first-pact'){
        if(!hasBattle(data)||(body.journey===true&&data.state.journeyEncounterId!==body.encounterId))throw new Error('The arena did not confirm the teams. Try again.');
    }else if(!RECORD_ACTIONS.includes(String(action))){
        const j=data.progress?.journey;
        const map=journeyArea(j?.position?.area);
        if(action==='journey-answer'&&!validInvitation(data.invitation))throw new Error('The challenge reply could not be confirmed.');
        // A reply with no record at all keeps its own line. A damaged record gets the one below.
        if(!data.progress)throw new Error(recordMissing);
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
    const curtain=useRef<Curtain>(null);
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
    return createPortal(<><Journey key={props.character.name} {...props} curtainRef={curtain}/><JourneyCurtain ref={curtain}/></>,document.body);
}
export default FirstPact;
/** Mounted beside the arena, so it speaks up only once the arena itself has loaded. */
function Shown({onShown}:{onShown:()=>void}){
    const shown=useEffectEvent(onShown);
    useEffect(()=>shown(),[]);
    return null;
}
function JourneySheet({label,kind,onDismiss,children}:{
    label:string;kind?:Panel|'say';onDismiss?:()=>void;children:ReactNode;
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
    useEffect(()=>{
        const dialog=ref.current;
        // The talk box places its own focus.
        if(!dialog?.open||kind==='say')return;
        dialog.scrollTop=0;
        const initial=dialog.querySelector<HTMLElement>('[data-pact-start]:enabled, .pact-pack .pact-lines button[aria-pressed=true]:enabled, .pact-guide .pact-lines button:enabled');
        if(!initial&&!kind)return;
        // A press still held from the road must not close the sheet it has just opened, or leave the journey.
        (initial??(kind==='exit'?undefined:[...dialog.querySelectorAll<HTMLElement>('button:enabled,summary,input:enabled,select:enabled')]
            .find(control=>!control.matches('.journey-back')&&control.getClientRects().length))??dialog).focus({preventScroll:true});
        // A long objective can push the returning command below the fold.
        if(kind==='menu')initial?.scrollIntoView({block:'nearest',inline:'nearest'});
    },[kind]);
    return <dialog ref={ref} tabIndex={-1} className={'journey-sheet'+(kind?' journey-'+kind:'')} aria-label={label}
        data-gamepad-arrow-keys="true" onKeyDown={event=>handleJourneySheetKey(event,onDismiss)}
        onCancel={event=>{event.preventDefault();onDismiss?.();}}>{children}</dialog>;
}
function Journey(props:Props&{curtainRef:RefObject<Curtain|null>}){
    const {character,sharedImages,onExit,onBattleActiveChange,onVersionedCharacter,curtainRef}=props;
    const atlasKey='firstPact.atlasMark.'+character.name.toLowerCase();
    const savedMark=useMemo(()=>{
        try{return localStorage.getItem(atlasKey);}catch{return undefined;}
    },[atlasKey]);
    const [atlasSelection,setAtlasSelection]=useState<{key:string;id?:string;trainee?:string}>();
    const [reply,setReply]=useState<Reply|null>(null),latest=useRef<Reply|null>(null);
    const [events,setEvents]=useState<Awaited<ReturnType<typeof loadSceneBook>>>();
    const [error,setError]=useState(''),[busy,setBusy]=useState(false),lock=useRef(false),alive=useRef(false);
    const [panel,setPanel]=useState<Panel>('world'),[site,setSite]=useState<JourneySite|null>(null),[order,setOrder]=useState<string[]>([]);
    const [talkSheet,setTalkSheet]=useState(false),[topic,setTopic]=useState('');
    // The talk box or a scene has said the opening line, so the team sheet leaves it out.
    const [spoken,setSpoken]=useState(false),[starting,setStarting]=useState(false);
    const [clearing,setClearing]=useState<WayScene&{name:string}>();
    const [freshWild,setFreshWild]=useState(''),[heard,setHeard]=useState('');
    const [titleShown,setTitleShown]=useState(false),[sign,setSign]=useState<{name:string;region:string}>();
    const outdoors=useRef(''),dim=useRef(0),[dimmed,setDimmed]=useState(false);
    const raise=useCallback(()=>{
        window.clearTimeout(dim.current);dim.current=0;setDimmed(false);curtainRef.current?.lift();
    },[curtainRef]);
    const ink=useCallback(async()=>{
        window.clearTimeout(dim.current);dim.current=0;setDimmed(false);await curtainRef.current?.ink();
    },[curtainRef]);
    useEffect(()=>()=>window.clearTimeout(dim.current),[]);
    const [rosterView,setRosterView]=useState<'all'|'traveling'|'resting'|'favorites'|'sanctuary'>('all');
    const [shelf,setShelf]=useState<string[]>();
    const [saves,setSaves]=useState(0);
    const [rosterSearch,setRosterSearch]=useState('');
    const [menuPage,setMenuPage]=useState<MenuPage>();
    const fieldOptions=useJourneyOptions();
    const sprites=useRef(fieldOptions.sprites);
    useEffect(()=>{sprites.current=fieldOptions.sprites;},[fieldOptions.sprites]);
    const shopOrder=useJourneyOrder(character,onVersionedCharacter);
    const sealCount=journeySealCount(character);
    const [fieldReply,setFieldReply]=useState('');
    const loadCompanions=useCallback(async()=>{
        const data=await request<{companions:JourneyCompanionRecord[]}>('/api/first-pact/state',{playerName:character.name,action:'journey-companions'});
        return data.companions;
    },[character.name]);
    const loadRecords=useCallback(()=>request<FieldLedger>('/api/first-pact/state',{playerName:character.name,action:'journey-records'}),[character.name]);
    const [openedBattle,setBattle]=useState<{state:ShowdownStateView;resumed:boolean;gains?:JourneyExperience[];
        site?:JourneySite;restored?:boolean;line?:string;again?:boolean}|null>(null);
    const battle=openedBattle?.state;
    const [replay,setReplay]=useState<{id:string;page:number}|null>(null);
    /** Half health is explained once per visit, after the first fight that leaves a whole party hurt.
     * A later visit may say it again. Nothing is saved for it. */
    const toldHealth=useRef(false);
    const conceding=useRef(false),[concession,setConcession]=useState<{pending:boolean;error:string|null}>({pending:false,error:null});
    const [retry,setRetry]=useState(0),[line,setLine]=useState(0);
    const [binding,setBinding]=useState<FieldBinding|null>(null);
    const apply=useRef(onVersionedCharacter);
    const carriedPets=useRef(character.pets);
    useEffect(()=>{carriedPets.current=character.pets;},[character.pets]);
    const openShowdown=useCallback(async(state:ShowdownStateView,source:'field'|'desk'|'resume',stillCurrent:()=>boolean=()=>true,line?:string)=>{
        void loadShowdown().catch(()=>undefined);
        const warm=sprites.current ? null : await retryDynamicImport(()=>import('../lib/pet-model-preload'),0,0,8_000).catch(()=>null);
        const pets=journeyPets(carriedPets.current,latest.current?.journeyChoices);
        const warming=warm?.warmShowdownModels(state,state.journeyEncounterId?pets.map(p=>({...p,id:'owned:'+p.id})):pets).catch(()=>undefined);
        // Give the models a head start. A slow road match can open with field
        // sprites while the same loader finishes in the background.
        if(warming&&state.journeyEncounterId){
            let timer:number|undefined;
            try{
                await Promise.race([warming,new Promise<void>(done=>{timer=window.setTimeout(done,1000);})]);
            }finally{window.clearTimeout(timer);}
        }else await warming;
        if(source!=='resume')await ink();
        if(!alive.current||!stillCurrent()){raise();return;}
        const j=latest.current?.progress.journey;
        const opponent=state.journeyEncounterId ? journeyEncounter(state.journeyEncounterId) : undefined;
        // Preview each pet as a participant. The server records who actually
        // entered, including reserves, and only pays after a win.
        const team=state.player.map(p=>p.id);
        const gains=j&&opponent&&source!=='desk'&&!j.fight?.replay
            ? winningJourneyExperience(j,opponent,team,team) : undefined;
        setConcession({pending:false,error:null});
        setBattle({state,resumed:source==='resume',gains,line,again:j?.rival?.firstBout==='faced',restored:!!j&&!!opponent&&journeyHasSeal(j,opponent.district),
            site:j&&opponent&&source!=='desk'?journeyArea(j.position.area)?.sites.find(s=>siteEncounter(s,j)===opponent.id):undefined});
    },[ink,raise]);
    const tab=journeyTab('firstPact'),[roster,setRoster]=useState<RoadRoster|null>(null);
    const enteredFor=useRef('');
    const [peer,setPeer]=useState(''),[invitation,setInvitation]=useState<Reply['invitation']>(null),[inviteSent,setInviteSent]=useState('');
    useEffect(()=>{apply.current=onVersionedCharacter;},[onVersionedCharacter]);
    const adopt=useCallback((data:Reply)=>{
        if(!alive.current)return false;
        if(!data?.progress)throw new Error(recordMissing);
        if(hasPlayerSave(data,character.name)&&data._saveVersion>0)apply.current?.(data.character,data._saveVersion);
        // A reconnect read may finish after a move. Save receipts and road
        // revisions advance independently, even on the same response.
        if((data.progress.journey?.revision??-1)<(latest.current?.progress.journey?.revision??-1))return false;
        // A concession can reuse the current road and choices, never a previous save receipt.
        const {character: _character,_saveVersion: _version,...road}=data;
        if(road.binding!==undefined)setBinding(road.binding);
        const from=latest.current?.progress.journey?.position.area,place=journeyArea(road.progress.journey?.position.area??'');
        if(place&&place.id!==from){
            const inside=place.kind==='home'||place.kind==='rest';
            // Stepping back out of a room is the same place, not a new one.
            setSign(from&&!inside&&place.id!==outdoors.current?{name:place.name,region:JOURNEY_ROADS[Math.min(place.district,5)].town}:undefined);
            if(!inside)outdoors.current=place.id;
        }
        latest.current=road;setReply(road);
        if(currentTravelers(road.roster,road.progress.journey?.position.area))setRoster(road.roster);
        if(validInvitation(road.invitation))setInvitation(road.invitation);
        if(road.grantedSeals)setFieldReply('Fen gave you '+road.grantedSeals+' Worn Beast Seal'+(road.grantedSeals===1?'.':'s.'));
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
            async function arrive():Promise<Reply>{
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
                    ?{...stored,roster:arrival.roster,grantedSeals:arrival.grantedSeals??stored.grantedSeals,
                        ...(arrival.character&&{character:arrival.character,_saveVersion:arrival._saveVersion})}
                    :{...stored,...arrival};
            }
            try{
                // Recheck the road once after a terminal result. A stale Court
                // reference must not start a loop of lookups or settlements.
                let cleared:string|undefined;
                for(let pass=0;pass<2;pass++){
                    let data=await arrive();
                    if(!current)return;
                    if(!data.previousBattle&&!data.progress.journey)throw new Error(crossingUnavailable);
                    const seen=latest.current;
                    // The party may have walked on while this was being asked.
                    if(seen?.progress.journey&&data.progress.journey&&seen.progress.journey.revision>data.progress.journey.revision)
                        data={...data,progress:seen.progress,journeyChoices:seen.journeyChoices,binding:undefined};
                    if(!adopt(data))return;
                    const id=data.previousBattle??data.progress.journey?.fight?.sessionId;
                    if(!id)return;
                    if(id===cleared)break;
                    const stillHere=()=>current&&(latest.current?.previousBattle??latest.current?.progress.journey?.fight?.sessionId)===id;
                    const recovered=await recoverShowdownSession(character.name,id);
                    if(!stillHere())return;
                    if('error' in recovered)throw new Error(recovered.error);
                    if('state' in recovered&&!recovered.state.finished){
                        await openShowdown(recovered.state,'resume',stillHere);
                        return;
                    }
                    cleared=id;
                }
                throw new Error('The previous battle is still being cleared. Try again in a moment.');
            }catch(e){if(current)setError(e instanceof Error && !(e instanceof TypeError) ? e.message : crossingUnavailable);}
        })();
        return()=>{current=false;alive.current=false;};
    },[adopt,character.level,character.name,openShowdown,post,retry]);
    const sparRoom=reply?.progress.journey?.spar?.room;
    const drill=reply?.progress.journey?.drill;
    const showingHospital=Boolean(character.hospitalized&&props.onHospital);
    useEffect(()=>{onBattleActiveChange?.(!showingHospital&&Boolean(binding||battle||sparRoom||drill));return()=>onBattleActiveChange?.(false);},[showingHospital,binding,battle,sparRoom,drill,onBattleActiveChange]);
    /** `door` dims the view while the way is asked for. `landed` runs together with the new state. */
    const act=useCallback(async(action:string,extra:Record<string,unknown>={},door=false,landed?:()=>void):Promise<JourneyProgress|null>=>{
        if(!alive.current||lock.current)return null;
        if(action==='wild')warmWildPetBinding();
        // Closing the result of Fen's bout keeps the line about his gift.
        if(action!=='ack-result')setFieldReply('');
        lock.current=true;setBusy(true);setError('');
        const from=latest.current?.progress.journey?.position.area,cover=door?curtainRef.current?.fade():undefined;
        try{
            const data=await post(action,extra);
            if(!alive.current){raise();return null;}
            // A step answers with the traveling party alone. The rest of the roster stays as it was.
            if(action==='walk'&&latest.current)data.journeyChoices=[...new Map([...latest.current.journeyChoices??[],...data.journeyChoices??[]].map(o=>[o.key,o])).values()];
            if(action==='wild'&&data.binding){setFreshWild(data.binding.token);await ink();}
            await cover;
            if(!alive.current){raise();return null;}
            if(!adopt(data))throw new Error('Your journey changed. Check your position and try again.');
            landed?.();
            if(door){
                if(data.progress.journey?.position.area===from)raise();
                else{setDimmed(true);dim.current=window.setTimeout(raise,600);}
            }
            if(action!=='walk'&&action!=='state')setSaves(n=>n+1);
            return data.progress.journey??null;
        }
        catch(e){
            raise();
            if(alive.current){
                setError((e as Error).message);
                try{adopt(await post('state'));}catch{/* Surface the original failure. */}
            }
            return null;
        }
        finally{lock.current=false;if(alive.current)setBusy(false);}
    },[post,adopt,curtainRef,ink,raise]);
    const storage=useJourneyStorage(character.name,panel==='party',rosterSearch);
    const options=useMemo(()=>{
        const near=reply?.journeyChoices??[],keys=new Set(near.map(o=>o.key));
        return [...near,...storage.known.filter(o=>!keys.has(o.key))];
    },[reply?.journeyChoices,storage.known]);
    const travelers=useMemo(()=>journeyPets(character.pets,options),[character.pets,options]);
    const roster0=useRef<HTMLDivElement>(null),shownRows=useRef(-1);
    useEffect(()=>{
        // The button that asked for more may be gone, so the first new companion takes the focus.
        if(shownRows.current<0||storage.rows.length<=shownRows.current)return;
        roster0.current?.querySelector<HTMLElement>('[data-stored="'+shownRows.current+'"]')?.focus();
        shownRows.current=-1;
    },[storage.rows.length]);
    const entrance=useMemo(()=>{
        if(!openedBattle)return;
        const {state,site,restored,line,again}=openedBattle,met=journeyEncounter(state.journeyEncounterId??''),foe=met&&encounterLines(met,again);
        return journeyEntrance({state,site,restored,line,events:events?.values(),name:foe?.name??state.enemyTeamName,
            kind:foe?.habitat?'habitat':foe?.kind==='wild'?'wild':'trainer',result:foe&&{win:foe.win,loss:foe.loss}});
    },[openedBattle,events]);
    const j=reply?.progress.journey,area=j?journeyArea(j.position.area):undefined;
    function markPlace(areaId?:string,siteId?:string,trainee?:string){
        const id=areaId&&siteId?areaId+'/'+siteId:areaId;
        // Only a trail the player picked on this road signals an imminent encounter.
        if(siteId?.startsWith('tracks-') && areaId===area?.id)warmWildPetBinding();
        setAtlasSelection({key:atlasKey,id,trainee});
        try{
            if(id)localStorage.setItem(atlasKey,id);
            else localStorage.removeItem(atlasKey);
        }catch{/* Keep the traveler's mark for this visit. */}
    }
    const {night}=useJourneySky(area?.district??0),region=area?.district;
    useEffect(()=>{
        if(region===undefined)return;
        // Neighboring districts never share a tune. Night has one of its own.
        setBackgroundMusicRegion(night?1:[0,2,3][region%3]);
        return ()=>setBackgroundMusicRegion(null);
    },[region,night]);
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
    const bowlPost=foot?.area==='lanternwood-road'?area?.sites.find(s=>s.id==='field-note')?.tile:undefined;
    const bowlCue=foot&&bowlPost&&Math.abs(foot.x-bowlPost[0])+Math.abs(foot.y-bowlPost[1])<=4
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
    // A frontier place sounds like what it is: rooms and caves indoors, a hamlet as a village, anything else as open road.
    const wilds=area?.frontier?journeyGroundSound(area.id):undefined;
    const ambience:GameAmbienceCue|null=!area||battle||sparRoom||drill?null:wilds?wilds:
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
        setRosterView('all');
        setRosterSearch('');
        const available=latest.current?.journeyChoices?.filter(o=>!o.disabled&&!o.stored)??[];
        const defaults=available.filter(o=>o.owned).slice(0,JOURNEY_PARTY_SIZE).map(o=>o.key);
        setOrder(p.party.length?p.party:defaults);setPanel('party');
    }
    async function inspect(s:JourneySite,through=false){
        const current=latest.current?.progress.journey;if(!current||lock.current)return;
        const here=journeyArea(current.position.area)!;
        setSite(s);setError('');setMenuPage(undefined);setTalkSheet(false);setTopic('');setSpoken(false);
        if(s.kind==='door'){
            // Walking into a wall door, or tapping it, goes through. Interact beside one still asks.
            // A way a field art opened never asks.
            if((s.obstacle||(through?walkingExitTile(here,s):openSill(here,s)))&&siteAvailable(s,current)){
                await act('interact',{site:s.id},leadsAway(s,current));
            }else setPanel('talk');
            return;
        }
        if(s.kind==='party'){prepareParty(current);return;}
        if(s.kind==='refuge'){
            if(area?.kind==='rest')primeGameAudio(['refuge-bowl']);
            setPanel('rest');return;
        }
        if(s.kind==='battle'){
            if(!openFight(s,current)){setPanel('talk');return;}
            if(s.scene&&!current.scenes.includes(s.scene)){
                await act('interact',{site:s.id});return;
            }
            // Caught in a lane, the fight starts at once with the line on the card. Anyone who cannot fight has to be seen to first.
            if(!journeyAmbush(here,current,s)){setPanel('talk');return;}
            if(current.party.every(key=>latest.current?.journeyChoices.some(o=>o.key===key&&!o.disabled)))
                await startBattle(s,current.party,true);
            else{setOrder(current.party);setPanel('formation');}
            return;
        }
        if(s.kind==='person'&&s.scene&&!current.scenes.includes(s.scene)){
            await act('interact',{site:s.id});return;
        }
        if(s.kind==='tower'){setPanel('exit');return;}
        if(s.kind==='desk'){if(await act('interact',{site:s.id}))setPanel('desk');return;}
        setPanel('talk');
    }
    /** `direct` skips the team sheet. When it is refused or cannot be reached, the sheet opens with the reason. */
    async function startBattle(target=site,team=order,direct=false){
        const now=latest.current?.progress.journey,foe=target&&now?journeyEncounter(siteEncounter(target,now)??''):undefined;
        if(lock.current||!target||!now||!foe)return;
        lock.current=true;setBusy(true);setStarting(direct);setError('');setFieldReply('');
        try{
            const data=await request<{state:ShowdownStateView}>('/api/pet/showdown',{action:'first-pact',journey:true,playerName:character.name,
                site:target.id,encounterId:foe.id,revision:now.revision,petIds:team});
            if(!alive.current)return;
            // Only a trainer who caught the party in a lane has not been heard yet.
            await openShowdown(data.state,'field',undefined,direct&&target.kind==='battle'?encounterGreeting(foe,now):undefined);
            if(alive.current)setPanel('world');
        }catch(e){
            raise();
            if(alive.current){
                setError((e as Error).message);
                try{adopt(await post('state'));}catch{/* Retain the retry. */}
                const after=latest.current?.progress.journey;
                if(direct&&alive.current&&after&&!after.fight&&after.position.area===now.position.area){
                    setSite(target);setOrder(team);setPanel('formation');
                }
            }
        }
        finally{lock.current=false;if(alive.current){setBusy(false);setStarting(false);}}
    }
    function healthNews(before:JourneyProgress|undefined,after:JourneyProgress){
        if(toldHealth.current||!firstHurt(before,after))return '';
        toldHealth.current=true;
        return HALF_HEALTH_LINE;
    }
    async function leaveBattle(){
        if(battle&&!battle.journeyEncounterId){setBattle(null);setPanel(latest.current?.previousBattle&&!latest.current.progress.journey?'world':'desk');setRetry(n=>n+1);return;}
        const before=latest.current?.progress.journey, updated=await act('state');
        if(updated&&!updated.fight){
            setBattle(null);setPanel('world');
            const news=healthNews(before,updated);
            if(news)setFieldReply(news);
        }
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
    async function deskFight(id:string,team:string[],replayMode?:'hard'|'unbroken'|'weekly'|'chronicle',runId?:string){
        if(!alive.current||lock.current)return;
        lock.current=true;setBusy(true);setError('');setFieldReply('');
        try{
            const r=await request<{state:ShowdownStateView}>('/api/pet/showdown',{playerName:character.name,action:'first-pact',encounterId:id,
                ...(runId?{runId,rentalOrder:team}:{petIds:team}),
                ...(replayMode==='chronicle'?{replay:{unbroken:true,hard:latest.current?.progress.replays.run?.hard===true}}:
                    replayMode?{journey:true,replayMode,revision:latest.current?.progress.journey?.revision}:{})});
            if(alive.current){await openShowdown(r.state,'desk');if(alive.current)setPanel('world');}
        }catch(e){
            raise();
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
        <strong>{battle.enemyTeamName}</strong><span>Opening the arena…</span></div>}><Shown key={'shown-'+battle.sessionId} onShown={raise}/><Showdown key={battle.sessionId} entrance={entrance} initialState={battle} resumed={openedBattle?.resumed}
        artOrder={j?.artOrder}
        winPreview={(key,reserve)=><JourneyWinPreview gain={openedBattle?.gains?.find(row=>row.key===key)} reserve={reserve}/>}
        playerPets={battle.journeyEncounterId?travelers.map(p=>({...p,id:'owned:'+p.id})):character.pets??[]}
        sharedImages={sharedImages} submitTurn={(commands,round)=>submitShowdownTurn(character.name,battle.sessionId,commands,round)}
        onForfeit={()=>void concedeBattle()} forfeitStatus={concession}
        onFinished={()=>{}} onExit={()=>{setHeard(battle.sessionId);void leaveBattle();}} onRematch={()=>void leaveBattle()} hideRematch exitLabel="Return to the road"/></Suspense>;
    if(arena||drill||sparRoom)return <main className={arena ? "journey-screen journey-combat journey-road-battle" : "journey-screen journey-combat"} data-pact-battle={arena?'road':sparRoom?'spar':'drill'} onKeyDown={arena||sparRoom?handleJourneyDuelKey:undefined}>
        <JourneySpriteView value={fieldOptions.sprites}>
        {arena}
        {drill&&<Suspense fallback={<p role="status">Opening the field drill…</p>}><DrillArena key={drill.sessionId}
            sessionId={drill.sessionId} name={journeyDrill(drill.area)?.name??'Instructor'} character={character} sharedImages={sharedImages}
            settle={async()=>{const updated=await act('state');if(!updated||updated.drill)throw new Error('The drill result is still being recorded.');}}/></Suspense>}
        {sparRoom&&<Suspense fallback={<p role="status">Opening your paired arena…</p>}><LiveArena journeyRoom={sparRoom} journeyAreaName={area?.name} playerName={character.name} character={character} sharedImages={sharedImages}
            onExit={()=>{setRetry(n=>n+1);setPanel('world');setMenuPage(undefined);}} onFullscreenChange={props.onFullscreenActiveChange}/></Suspense>}
        </JourneySpriteView>
        {error&&<p role="alert" className="journey-error">{error}</p>}
    </main>;
    if(!j||!area||!reply||reply.previousBattle||!events)return (
        <main className="journey-screen journey-admission journey-loading">
            <section className="journey-sheet">
                <small>Celestial Tower</small>
                <h1>The Six Shrines</h1>
                <p role="status">{error||'Crossing into the past…'}</p>
                <div className="journey-options">
                    {error&&<button onClick={()=>{setError('');setRetry(n=>n+1);}}>Retry crossing</button>}
                    <button onClick={onExit}>Return to the Tower</button>
                </div>
            </section>
        </main>
    );
    if(j.veteran&&!j.veteranEntryChosen&&j.scene?.id==='wake'&&!battle)return <main className="journey-screen journey-admission">
        <section className="journey-sheet" aria-label="Court admission"><small>Celestial Tower</small><h1>The Six Shrines</h1>
            <p>The registrar kept your place in Tournament City. The ferry family’s road begins at the slipway house.</p>
            <div className="journey-options"><button disabled={busy} onClick={()=>void act('begin-road')}>Begin the six shrines</button>
                <button disabled={busy} onClick={()=>void act('visit-lobby',{},true)}>Tournament postgame</button></div>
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
        return home?'Field companion · '+home:key.startsWith('loan:')?'Borrowed':choice(key)?.stored?'Sanctuary':'Owned';
    };
    const partyDraft=panel==='party'?resolveJourneyParty(order,options):null;
    const soloBout=panel==='formation'&&!!candidate?.habitat;
    const leadCount=panel==='formation' && candidate && journeyBattleFormat(candidate)==='1v1'?1:2;
    const entrants = soloBout ? order.slice(0,1) : order;
    const projectedLevels=panel==='formation'&&candidate
        ? winningJourneyExperience(j,candidate,entrants,entrants.slice(0,leadCount)) : [];
    const battleBackdrop=panel==='formation' && journeyBattlePlace(candidate?.id);
    const again=!!candidate && ['road','spur','trail'].includes(candidate.kind) && j.cleared.includes(candidate.id);
    const practiced=again && candidate.kind==='road';
    const roadPractice=panel==='formation' && practiced;
    const practiceRewards=roadPractice&&candidate ? winningJourneyExperience(j,candidate,entrants,entrants) : [];
    const practiceLevel=roadPractice || panel==='rest' || panel==='party' || panel==='companions' ? Math.min(j.finalists?100:99,earnedJourneyLevel(j)) : 0;
    const needsPractice=(panel==='party'?order:j.party).some(key=>(member(key)?.level??1)<practiceLevel);
    const beaten=(road:typeof district)=>j.cleared.includes(road.id+'-handler');
    const practiceAvailable=needsPractice || ((panel==='companions'||panel==='rest') && !j.lobbyReturn
        && j.party.some(key=>!choice(key)?.disabled && (member(key)?.level??1)<journeyTrainingLimit(practiceLevel,!!j.finalists)));
    const practiceRoad=practiceAvailable && (beaten(district)?district:JOURNEY_ROADS.slice().reverse().find(beaten));
    function findPractice(){
        if(!practiceRoad)return;
        const road=practiceRoad.id+'-road';
        markPlace(road,encounterSite(journeyArea(road),practiceRoad.id+'-handler',j!)?.id);
        setPanel('atlas');
    }
    const practiceHint=needsPractice&&<p>A practice win with a road handler you’ve beaten brings your lower-level companions up to journey level {practiceLevel}.</p>;
    const practiceLink=practiceRoad&&<button onClick={findPractice}>
        {needsPractice?'Find ':'Practice with '}{practiceRoad.handlers[0].name} on {practiceRoad.road}
    </button>;
    const health=panel==='formation'&&candidate?boutHealth(j,candidate,j.party)
        :{shown:panel==='party',line:panel==='party'&&j.health?'Confirming your companions here restores everyone to full health.':undefined};
    const teamHealth=(key:string)=>health.shown?healthNote(hurtPercent(j,key)):'';
    let matchLine='';
    if(panel==='formation'&&candidate&&!soloBout){
        const foes=journeyOpponentCount(candidate,order.length),pair=candidate.name.includes(' and ');
        matchLine=leadCount===1?'Singles · One companion at a time. '+candidate.name+(pair?' bring ':' brings ')+COUNT[foes]+'.'+(order.length>1?' You can switch between attacks.':'')
            :foes>2?'They bring two leads and '+COUNT[foes-2]+' in reserve.':'They bring one pair and no reserves.';
        if(leadCount===2&&order.length===1)matchLine+=candidate.id==='floodbell-keeper'
            ?' Eda sends out two at once. Bring a second companion if you can.':' Your companion will face both leads alone.';
        if(candidate.kind==='keeper'&&candidate.element)matchLine+=' '+candidate.name+' favors '+candidate.element+' companions.';
    }
    const firstFinal=candidate?.id==='sitting-4'&&!j.finalists&&!j.closed;
    const formationNeedsRefuge=panel==='formation'&&order.some(key=>{
        const selected=choice(key);
        return !selected||!!selected.disabled;
    });
    function companionPortrait(option: JourneyChoice | undefined) {
        if (!option) return undefined;
        const owned = option.owned ? travelers.find(p => 'owned:' + p.id === option.key) : undefined;
        return owned ? petScenicPortraitImage(owned,sharedImages)
            : sharedImages['petcard:' + option.species] || PET_SCENIC_PORTRAITS[option.species] || option.image;
    }
    const inRosterView=({key,stored}:JourneyChoice,view:typeof rosterView)=>view==='favorites'?!!j.camp?.favorites?.includes(key):
        view==='traveling'?order.includes(key):view==='sanctuary'?!!stored:!stored&&(view==='all'||!order.includes(key));
    const shownView=rosterView==='sanctuary'&&!storage.total?'all':rosterView;
    const nearby=options.filter(o=>inRosterView(o,shownView)&&(o.name+' '+(o.battleStyle??'')).toLowerCase().includes(rosterSearch.trim().toLowerCase()));
    // The server has already searched the Sanctuary.
    const rosterRows=shownView==='sanctuary'?storage.rows:shownView==='all'?[...nearby,...storage.rows]:nearby;
    const shelfShown=shownView==='all'||shownView==='sanctuary';
    const close=()=>{setPanel('world');setMenuPage(undefined);setError('');setTalkSheet(false);setTopic('');};
    function openFieldPage(page:MenuPage|'menu'){
        if(page==='companions'&&(!j?.party.length||j.lobbyReturn))page='menu';
        playPetSfx('uiConfirm');
        if(page==='shop'||page==='bag'){shopOrder.clear();setShelf(undefined);}
        setMenuPage(panel==='menu'&&page!=='menu'?page:undefined);
        setPanel(page);
    }
    function dismissSheet(){
        playPetSfx('uiCancel');
        if(menuPage&&panel!=='menu'){setPanel('menu');setError('');}
        else close();
    }
    const bowls=panel==='companions'?closestPartyBowls(j):undefined;
    const lead=fieldOptions.companion&&!j.lobbyReturn?choice(j.party[0]):undefined;
    const menuProps={ journey:j, choices:options, marked, sealCount, open:openFieldPage,
        mark:(areaId?:string,siteId?:string)=>{markPlace(areaId,siteId);close();} };
    const watchers=site?.kind==='animal'?j.party.map(choice).filter((o):o is JourneyChoice=>!!o&&!o.disabled):[];
    const host=candidate?.habitat?watchers.find(o=>o.key==='loan:habitat-'+candidate.habitat):undefined;
    const challengers=j.party.filter(key=>key!==host?.key);
    const familiar=watchers.find(o=>o.key!==host?.key&&o.key===j.habitatFriends?.[district.id]?.key)
        ?? watchers.find(o=>o.key!==host?.key&&o.key===j.wildlife?.[area.id]);
    const chooseSolo=(key:string)=>setOrder([key,...j.party.filter(id=>id!==key)]);
    async function commitAction(action:string, extra?:Record<string,unknown>, door=false) {
        const updated=await act(action,extra,door);
        if(!updated)return;
        close();
        if(action==='field-art'&&site){
            const element=journeySpecies(choice(String(extra?.helper))?.species??'')?.element;
            const find=updated.fieldFinds?.[updated.position.area+'/'+site.id+'/'+element];
            const note=fieldNoteProgress(updated,updated.position.area);
            if(find)setFieldReply(find.name+' · '+fieldArt(find.element)?.[2]+(find.xp?' +'+find.xp+' XP':'')+
                (note.remaining.length ? ' · '+note.found+'/'+note.total : ' · Field note complete!'));
        }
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
        if(extra?.rest&&site&&area){
            if(area.kind==='rest')playGameSfx('refuge-bowl');
            const location=area.kind==='rest'?JOURNEY_ROADS[area.district].town:area.name;
            setFieldReply((site.after ? site.name+' · '+site.after+' ' : '')+'Rest point saved · '+location+(j?.health?'. Your companions are rested and ready.':''));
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
        }else if(activeScene.id.endsWith('-challenge')&&site?.kind==='battle'){setSpoken(true);setOrder(next.party);setPanel('formation');}
        else if(activeScene.id==='tower-return'||activeScene.id==='credits'){setPanel('exit');}
    }
    const partyArts=j.party.map(choice).flatMap(o=>o&&!o.disabled?[journeySpecies(o.species)?.element??'']:[]);
    const touch=site?frontierTouch(j,area.id,site,partyArts):undefined;
    const errandTown = district.id+'-town';
    const nextErrandStep = j.townErrands?.[errandTown] ?? 0;
    const errand = site?.kind === 'job' ? TOWN_ERRANDS[district.id]?.[nextErrandStep] : undefined;
    const canHelp = !!errand && !!site && siteAvailable(site,j) && !j.seenJobs.includes(errandTown) && site.errandStep === nextErrandStep;
    const keeperOpening = candidate?.id === 'floodbell-keeper'
        ? j.lastKeeperDefeat === candidate.id ? '“The water’s at the same step. Shall we try again?”' : '“The one on your left will brace. Watch the other one.”'
        : candidate && encounterGreeting(candidate,j);
    const revisitLine = site?.after ?? candidate?.win;
    const remembered=candidate?.kind==='keeper'&&keeperMemory(j,candidate.id);
    const habitat = HABITATS[district.id];
    const visitor=habitat?.visitingPartner;
    const practiceGreeting=visitor&&visitor.key===order[0]?visitor.greeting:habitat?.homePractice;
    const beatenBy = result && journeyEncounter(result.encounter);
    const lastOpponent = beatenBy && encounterLines(beatenBy,result.rematch);
    const rematch=rematchDestination(j);
    const partnerDistrict = result?.won && !result.habitatRematch ? lastOpponent?.habitat : undefined;
    const trainingSpot=recap && result?.won && !partnerDistrict && !j.closed && result.levels.some(row=>row.to>row.from)
        ? closestPartyBowls(j) : undefined;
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
    const grove=area.id===GROVE_AREA && site?.id==='visitor';
    const grovePet=grove?j.groveVisitor:undefined;
    const openHere=!!site&&siteAvailable(site,j);
    const fights=site?.kind==='battle'&&!!openFight(site,j);
    const fenBout=candidate?.id==='fen-first'&&openHere&&journeyMayFight(j,candidate);
    const practiceLine=district.handlers[0][journeyHasSeal(j,area.district)?'restoredPractice':'practice'];
    const recordedHere=roadRecord==='both'||roadRecord===(journeyHasSeal(j,area.district)?'after':'before');
    const message=site&&(touch?touch.text:site.kind==='battle'&&candidate?fights?practiced?practiceLine:keeperOpening:j.cleared.includes(candidate.id)?revisitLine:keeperOpening
        :fenBout?keeperOpening
        :grove ? grovePet&&!grovePet.token ? 'The '+wildSpeciesName(grovePet.template)+' is resting in the moss until midnight UTC. It is Lv '+groveWildLevel(grovePet.template)+'. Approaching uses one of your daily wild encounters, shared with the world. Bring a Beast Seal if you want to catch it.'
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
    // Everything a person, sign or find can say and be asked. The box shows it a line at a time; the sheet keeps the long parts.
    const shut=site?.obstacle&&!frontierWayOpen(site,j)?site.obstacle:undefined;
    const wayHelper=shut&&j.party.map(choice).find(o=>o&&!o.disabled&&journeySpecies(o.species)?.element===shut.element);
    const lockText=site&&!openHere?(area.id==='floodbell-town'&&site.seal===0?'The boat is still uphill. Fen waits for Eda to let a tide pass.':siteLockText(site,j)):undefined;
    const helpWanted=!!site?.workSide&&!!site.passage&&site.seal!==undefined&&journeyHasSeal(j,site.seal)&&!j.passages?.[site.passage];
    const seen=!!j.wildlife?.[area.id],watching=site?.kind==='animal';
    const habitatBout=watching&&candidate?.habitat&&journeyMayFight(j,candidate)?{
        label:host?'Practice with '+host.name:j.cleared.includes(candidate.id)?'Spar again':'Try a friendly bout',
        invite:j.cleared.includes(candidate.id)?undefined:'Win the bout to recruit the '+habitat.partner+'. It can travel with you right away or wait at a healer house.',
    }:undefined;
    const sealPitch=area.kind==='town'&&site?.id==='worker'
        ?area.id==='floodbell-town'?'“Going up Lamp Walk? I sell Beast Seals. Want a look?”':'“Heading out? I’ve got Beast Seals and supplies.”':undefined;
    const entryLabel=!site||recordedHere||!openHere?undefined:recordedSignal?'Read this entry again':site.scene||site.kind==='door'?site.name
        :site.id==='shutter'?'Wave across the ravine':site.kind==='note'?roadRecord?'Add a return entry':'Record field note':'Look outside';
    const refugeText=(j.refuge.area===area.id&&(area.kind==='rest'?district.healer.returning:site?.after))||site?.text||'You can rest here.';
    function markReferral(){
        if(!referral||referralMarked)markPlace();
        else markPlace(referral.destination,townWorker?referral.site:'wildlife');
    }
    const errandMarked=!!witnessErrand&&marked?.errandTown===witnessErrand.town;
    const resting=panel==='rest';
    // A keeper with a request to make is asked about that first, and the beds move to the sheet.
    const asking=resting&&touch&&touch.kind!=='line'&&!(touch.kind==='step'&&touch.blocked);
    const topics:(TalkTopic&{mark?:()=>void})[]=!site||resting?asking?[{id:'beds',label:'Ask about a bed'}]:[]:[
        ...(remembered?[{id:'match',label:'Remember our first match?',say:remembered.reply??remembered.line}]:[]),
        ...(witnessErrand?[{id:'errand',label:witnessErrand.step===0?'Can I give you a hand?':'Where do I go next?',
            say:witnessErrand.step===0?'“'+witnessErrand.invitation+'”':witnessErrand.stop.directions,
            follow:errandMarked?'Stop following this errand':'Follow this errand on the atlas',
            mark:()=>errandMarked?markPlace():markPlace(witnessErrand.town,'errand')}]:[]),
        ...(referral?[{id:'referral',label:referral.question,say:referral.directions,
            follow:referralMarked?'Remove destination mark':referral.mark,mark:markReferral}]:[]),
        ...(homeVisit?[{id:'visit',label:'Watch the '+habitat.partner}]:[]),
        ...(area.id==='home-bank'&&site.id==='fen'&&hasCompleteWildlifeJournal(j)?[{id:'journal',label:'Show Fen your wildlife journal'}]:[]),
        ...(openHere&&barterOffers(j,area.id,site.id).length?[{id:'barter',label:'Trade camp supplies'}]:[]),
    ];
    const asked=topics.find(t=>t.id===topic);
    const talking=(panel==='talk'||resting)&&!!site&&!talkSheet;
    const talk=talking&&(asked?.say?topicPlan({...asked,say:asked.say}):talkPlan({
        person:!!journeyFigure(site),touch,topics,helper:helpWanted,
        text:(resting?refugeText:message)??(site.kind==='door'?'The road continues here.':district.landmark),
        lock:resting?undefined:lockText,
        reason:site.kind==='battle'&&candidate&&openHere&&!j.cleared.includes(candidate.id)?journeyFightLockReason(j,candidate)
            :watching&&!seen&&!watchers.length?'Bring a ready companion from the bowls.':undefined,
        way:shut&&{element:shut.element,art:FRONTIER_ART[shut.element],ready:!!wayHelper},
        errand:canHelp?errand.action:undefined,
        door:site.kind==='door'?entryLabel:undefined,
        fieldNote:site.kind==='note'?{action:entryLabel,searches:site.id==='field-note'&&j.party.length>0}:undefined,
        window:site.kind==='window'?entryLabel:undefined,
        animal:watching?{seen,watcher:watchers[0]?.name,others:watchers.length>1}:undefined,
        approach:grovePet&&!grovePet.token?wildSpeciesName(grovePet.template):undefined,
        bout:fenBout?{label:'Have a bout with Fen'}:challengers.length?habitatBout:undefined,
        supplies:!!site.stock&&openHere,seals:sealPitch,
        drill:instructor?{offer:site.style==='practice-post'?undefined:repeatDrill?instructor.again:instructor.offer,repeat:repeatDrill}:undefined,
        refuge:resting&&!asking?{more:j.party.length>0||!!practiceRoad}:undefined,
    }));
    const figure=talking?journeyFigure(site):undefined;
    const face=!talking?undefined:figure?talkFace(site.name,events.values(),journeyHasSeal(j,area.district))??worldStandingFigureUrl(figure)
        :watching&&habitat?PET_SCENIC_PORTRAITS[habitat.template]:grovePet&&!grovePet.token?PET_SCENIC_PORTRAITS[grovePet.template]:undefined;
    const toggleSiteMark=()=>siteMarked||!site?markPlace():markPlace(area.id,site.id);
    const canMark=!!site&&(resting||panel==='talk'&&['person','animal','door','note','drill','window','sign'].includes(site.kind));
    /** The only way from a talk to a fight. Fen's first bout has nothing to choose when one companion is ready. */
    function beginFrom(){
        if(!site||!j)return;
        setSpoken(true);
        if(watching){
            const first=familiar?.key??challengers[0];
            if(!first)return;
            chooseSolo(first);
        }else if(fenBout&&j.party.length===1&&!choice(j.party[0])?.disabled){
            void startBattle(site,j.party,true);return;
        }else setOrder(j.party);
        setPanel('formation');
    }
    async function takeTouch(){
        if(site&&touch&&await commitAction('interact',{site:site.id}))setFieldReply(touchReply(touch));
    }
    /** The way opens on the server first. Its scene starts with the state that shows it open. */
    async function clearWay(){
        if(!site?.key||!shut||!wayHelper)return;
        const scene={key:site.key,site,element:shut.element,name:wayHelper.name,species:petVisualId(journeyPetArt(wayHelper,travelers))};
        await act('frontier-open',{site:site.id},false,()=>{close();setClearing({...scene,start:performance.now()});});
    }
    async function crossWay(cleared:JourneySite){
        setClearing(undefined);
        const now=latest.current?.progress.journey;
        // Refused or offline, the party stays on this side with the way open.
        if(now&&panel==='world'&&!lock.current&&!showInvitation&&cleared.target?.area===now.position.area&&siteAvailable(cleared,now))
            await act('interact',{site:cleared.id});
        if(cleared.obstacle)setFieldReply(cleared.obstacle.opened);
    }
    function answer({id,topic:about}:TalkChoice){
        if(!site||!j)return;
        const at={site:site.id};
        switch(id){
            case 'offer':case 'step':case 'find':void takeTouch();return;
            case 'field-art':void clearWay();return;
            case 'supplies':case 'seals':openFieldPage('shop');if(id==='supplies')setShelf(site.stock);return;
            case 'rest':void commitAction('interact',{...at,rest:true});return;
            case 'note':void commitAction('interact',at);return;
            case 'party':prepareParty(j);return;
            case 'errand':void act('interact',at);return;
            case 'watch':void act('interact',{...at,companion:watchers[0]?.key});return;
            case 'enter':void commitAction('interact',at,leadsAway(site,j));return;
            case 'window':if(recordedSignal)setReplay({id:recordedSignal,page:0});else void commitAction('interact',at);return;
            case 'bout':beginFrom();return;
            case 'approach':void commitAction('wild',{area:GROVE_AREA,slot:0});return;
            case 'drill':void commitAction('drill',at);return;
            case 'topic':{
                if(asked){asked.mark?.();close();return;}
                setTopic(about??'');
                if(!topics.find(t=>t.id===about)?.say)setTalkSheet(true);
                return;
            }
            case 'more':setTalkSheet(true);return;
            case 'decline':dismissSheet();
        }
    }
    const worldNotice=panel==='world'&&!recap&&!drillRecap&&!sparResult&&!j.fight&&!showInvitation;
    const roadCue=fieldReply||bowlCue||poolCue||(withinEarshot?'Three knocks come from behind the boards.':
        atLunchBench?'Three knocks from the serving hatch, east of the bench.':'');
    // Keep a training choice local to its marked animal. A chance encounter
    // on the way still opens with the usual lead.
    const slot = binding && Object.entries(j.wildVisit?.slots ?? {}).find(([,token])=>token===binding.token)?.[0];
    const trainee = binding && slot && atlasSelection?.key===atlasKey
        && atlasSelection.id===area.id+'/tracks-'+slot+'-'+binding.pet.templateId ? atlasSelection.trainee : undefined;
    if(binding)return <main className="journey-screen journey-combat journey-encounter" data-pact-battle="wild"
        style={{backgroundImage:'linear-gradient(#17151799,#17120ee6),url("/scenes/story/first-pact-'+district.id+'-challenge-v1.webp")'}}
        onKeyDown={event=>{
            if((event.target as HTMLElement).closest('.wild-binding-intro'))handleJourneySheetKey(event);
            else handleJourneyDuelKey(event);
        }}>
        <JourneySpriteView value={fieldOptions.sprites}>
        <Suspense fallback={<div className="pact-wild-arrival" role="status">
            <img alt="" src={petScenicPortraitImage(binding.pet,sharedImages)}/>
            <strong>{wildTitle(binding.pet.name,Number(slot??-1),j.wildVisit)}</strong>
            <span>{area.name} · Preparing the encounter…</span>
        </div>}><WildPetBinding character={character}
            sharedImages={sharedImages} pet={slot?{...binding.pet,name:wildTitle(binding.pet.name,Number(slot),j.wildVisit)}:binding.pet} token={binding.token}
            journey={{sealCount,shop:()=>openFieldPage('shop'),
                place:area.name,pets:travelers,fresh:freshWild===binding.token,onShown:raise,
                renderTraining:training=>training.team&&training.team.length>1
                    ?<div className="pact-wild-xp"><JourneyBattleGrowth levels={training.team.flatMap(({gain,name,learned,upcoming,statGains})=>gain?[{...gain,name,learned,upcoming,statGains}]:[])}
                        experience={training.team.flatMap(row=>row.gain??[])} choices={options} portrait={companionPortrait}/></div>
                    :<JourneyWildGrowth training={training}/>,
                team:j.party.flatMap(key=>{
                const companion=choice(key), record=member(key);
                if(!companion||!record)return [];
                return [{id:key.startsWith('owned:')?key.slice(6):key,name:companion.name,level:record.level,disabled:companion.disabled,health:hurtPercent(j,key),
                    preferred:key===trainee,element:journeySpecies(companion.species)?.element,
                    forecast:wildLevelForecast(record,journeyTrainingLimit(earnedJourneyLevel(j),!!j.finalists),binding.pet.rarity==='rare',
                        (slot?wildSlotLevel(area.id,Number(slot),j.wildVisit):groveWildLevel(binding.pet.templateId??''))??record.level)}];
            })}}
            onVersionedCharacter={(next,version)=>onVersionedCharacter?.(next,Number(version))??false}
            onResolved={(outcome,destination)=>{
                setBinding(null);close();
                void act('state').then(next=>{
                    if(!next||!alive.current)return;
                    const news=healthNews(j,next),say=(text:string)=>setFieldReply(text+(news&&' '+news));
                    const result=next.lastWild?.token===binding.token?next.lastWild:undefined;
                    const earned=result?.team?.flatMap(({gain,...row})=>gain?[{...row,gain}]:[])??[];
                    const one=result?.gain?{...result,gain:result.gain}:earned[0],leveled=earned.find(row=>row.gain.to>row.gain.from);
                    if(outcome==='captured'){
                        const level=result?.recruit&&(next.members.find(m=>m.key===result.recruit)?.level??result.wildLevel);
                        say(binding.pet.name+(destination==='sanctuary'
                            ?level?' is safe in your Sanctuary at Journey Lv '+level+'. Open Party to bring them along.':' is resting in your Sanctuary.'
                            :result?.recruit?' joined your roster. Open Party to bring them along.':' joined your roster. Open Party to find the nearest bowls.'));
                    }else if(earned.length>1)say(earned[0].name+' and '+(earned.length===2?earned[1].name:earned.length-1+' others')+' earned XP.'+
                        (leveled?' '+leveled.name+' reached level '+leveled.gain.to+'.':''));
                    else if(one)say(one.name+' earned '+one.gain.gained+' XP.'+
                        (one.gain.to>one.gain.from?' Lv '+one.gain.to+'!':'')+
                        (one.learned?.length?' Learned '+one.learned.map(art=>art.name).join(', ')+'.':''));
                    else if(news)setFieldReply(news);
                });
            }}/></Suspense>
        </JourneySpriteView>
        {panel==='shop'&&<JourneySheet kind="shop" label="Beast Seal shop" onDismiss={close}>
            <button type="button" className="journey-back" onClick={close}>Back to encounter</button>
            <JourneySupplies character={character} shop order={shopOrder} openShop={()=>{}} openBag={()=>{}} sealsOnly/>
        </JourneySheet>}</main>;
    return <main className="journey-screen" onKeyDown={activeScene?handleJourneyStoryKey:undefined}>
        <header className="journey-header"><div><PactStamp/><small>The Six Shrines{saves>0&&<span key={saves} className="pact-saved" aria-hidden="true">Saved</span>}</small><h1>{area.name}</h1></div>
            <nav aria-label="Journey"><button onClick={()=>openFieldPage('atlas')}><img src="/ui/icon-96/map.webp" alt=""/>Atlas</button>
            <button onClick={()=>openFieldPage('journal')}><img src="/ui/icon-96/scroll.webp" alt=""/>Journal</button>
            <button onClick={()=>openFieldPage('exit')}><img src="/ui/icon-96/gate.webp" alt=""/>Tower</button>
            <button className="pact-menu-trigger" onClick={()=>openFieldPage('menu')}><img src="/ui/icon-96/logbook.webp" alt=""/>Menu</button></nav></header>
        {!activeScene&&!titleShown&&<RoadTitle journey={j} place={area.name} onDone={()=>setTitleShown(true)}/>}
        {sign&&titleShown&&!activeScene&&!recap&&!dimmed&&!battle&&<PlaceSign {...sign} onDone={()=>setSign(undefined)}/>}
        <JourneyMap journey={j} mark={localAtlasMark(j,marked)} onWild={slot=>{if(!lock.current&&!binding)void act('wild',{slot,area:area.id});}} locked={Boolean(starting||binding||j.scene||replay||battle||drill||drillRecap||sparResult||sparRoom||invitation||panel!=='world'||recap||j.fight)}
            onMenu={openFieldPage} guide={marked&&nextJourneyStop(j,marked)}
            tracks={marked?.area.id===area.id?marked.animal:undefined} clearMark={()=>markPlace()}
            clearing={clearing} onCleared={cleared=>void crossWay(cleared)} onGround={()=>{if(dim.current)raise();}}
            settings={fieldOptions} lead={lead&&!lead.disabled?petVisualId(journeyPetArt(lead,travelers)):undefined}
            speaker={panel==='talk'||panel==='rest'||panel==='formation'?site??undefined:undefined}
            sharedImages={sharedImages} self={{name:character.name,avatarImage:character.avatarImage,playerModel:character.playerModel,starterWorldModel:readStarterWorldModel(character.starterWorldModel,character.avatarImage)}}
            peers={roster?.area===area.id?roster.travelers:[]}
            onWalk={tiles=>act('walk',{tiles})} onSite={(s,through)=>void inspect(s,through)} onPeer={p=>{setPeer(p.name);setInviteSent('');setPanel('traveler');}}/>
        {roadCue&&worldNotice&&!activeScene&&<p className="journey-field-reply" role="status">{roadCue}</p>}
        <div className="journey-status"><span className="pact-seal-progress"><PactStamp/><small>Shrines</small> {seals} / 6 seals</span>
            <button className="pact-stock" onClick={()=>openFieldPage('bag')} aria-label={'Bag · '+sealCount+(sealCount===1?' Beast Seal':' Beast Seals')}>
                <img src="/ui/icon-96/supply.webp" width="27" height="27" alt=""/><span>Bag</span><span className="pact-beast-count">· Beast Seals</span> ×{sealCount}
            </button>
            <button className="pact-stock" onClick={()=>openFieldPage('shop')}><img src="/ui/icon-96/shop.webp" width="26" height="26" alt=""/>Shop</button>
            {j.party.length&&!j.lobbyReturn
            ?<button type="button" className="journey-party-link" onClick={event=>{
                event.currentTarget.focus({preventScroll:true});setPanel('companions');
            }} aria-label={['Your companions',...j.party.flatMap(key=>{
                const percent=hurtPercent(j,key);
                return percent===undefined?[]:[(choice(key)?.name??'Companion')+' '+percent+'% health'];
            })].join(' · ')}>
                <strong>Companions</strong>
                <span className="pact-travelers" aria-hidden="true">{j.party.map(key=>{
                    const src=companionPortrait(choice(key)),percent=hurtPercent(j,key);
                    return src && <img key={key} src={src} alt="" width="36" height="36" data-hurt={percent}
                        style={percent===undefined?undefined:{'--pact-health':percent+'%'} as CSSProperties}/>;
                })}</span>
                <span className="pact-party-names">{j.party.map(key=>choice(key)?.name??j.finalistNames?.[key]??'Away').join(' · ')}</span>
                <b aria-hidden="true">›</b></button>
            :<span>{j.lobbyReturn?'The registrar is at the north counter.':'Mara and Fen are at the slipway.'}</span>}</div>
        {worldNotice&&errorNotice}
        {sparResult&&<JourneySheet label="Spar result"><h2>{sparResult.outcome==='draw'?'Your spar ended in a draw':sparResult.outcome==='win'?'You won the spar':'You lost the spar'}</h2>
            {j.sparRecord && <p>{j.sparRecord.win} wins · {j.sparRecord.loss} losses · {j.sparRecord.draw} draws · Best streak {j.sparRecord.best}</p>}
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
            </header>:<><small>{result.won?'Victory':lastOpponent?.habitat||result.encounter==='fen-first'?'Bout finished':j.lobbyReturn?'Tournament lobby':'Back at the refuge'}</small><h2>{lastOpponent?.name}</h2></>}
            {(result.sessionId!==heard||result.won&&result.habitatRematch)&&<p>{result.won ? result.habitatRematch?'The practice bout is over. Both companions take a breather.':lastOpponent?.win : lastOpponent?.loss}</p>}
            {result.replay==='weekly' && <p role="status">{result.won&&j.weekly?'This week’s sitting is in the book. Your best is '+j.weekly.rounds+' rounds with '+j.weekly.fallen+' fallen.':'The sitting stays open all week. Try again when you’re ready.'}</p>}
            {result.replay==='unbroken' && <p role="status">{!result.won?'The run ends here. Your records are safe.':
                j.unbrokenRound?'Unbroken · '+j.unbrokenRound+' of 7 won. Return to the registrar for the next bout.':
                'Seven victories! Difficulty '+((j.unbrokenClears??0)+1)+' unlocked.'}</p>}
            {rematch?.site.id==='rail'&&<p>Your next sitting starts with {JOURNEY_ROUNDS[0].name} at the rail. You keep all six seals.</p>}
            {partnerDistrict&&<JourneyPartnerOffer key={result.sessionId} district={partnerDistrict} journey={j} choices={options} marked={marked} markPlace={markPlace}
                busy={busy} takeAlong={waitingFieldRecruit(j)?takeFieldPartner:undefined}/>}
            {fieldResident&&<p>Stop by the {fieldResident.name.toLowerCase()} with your companion before you leave.</p>}
            {(result.keeperMemory||result.levels.length>0&&result.encounter==='lanternwood-keeper')&&<p>{keeperMemory(j,result.encounter)?.line}</p>}
            {!result.won && result.encounter === 'floodbell-keeper' && j.lastKeeperDefeat === result.encounter && area.id === 'home' &&
                <p><strong>Mara</strong> “I put your bowls out to dry.”</p>}
            {!result.won&&area.kind==='rest'&&j.refuge.area===area.id&&<p><strong>{district.healer.name}</strong> “{district.healer.returning}”</p>}
            <JourneyBattleGrowth levels={result.levels} experience={result.experience} choices={options} portrait={companionPortrait}/>
            {result.encounter==='floodbell-handler' && result.levels.some(row=>row.upcoming) && <p>Spend Growth Points at a healer house.</p>}
            <button disabled={busy} onClick={()=>void act('ack-result',{sessionId:result.sessionId})}>
                {partnerDistrict&&!j.party.includes('loan:habitat-'+partnerDistrict)?'Meet at the bowls later':'Continue'}</button>
            {trainingSpot && <button type="button" className="pact-train-link" disabled={busy} onClick={async()=>{
                const next=await act('ack-result',{sessionId:result.sessionId});
                if(next && !next.lastResult)markPlace(trainingSpot.area,trainingSpot.site);
            }}><img src="/ui/icon-96/upgrades.webp" width="24" height="24" alt=""/>Find training</button>}
            {rematch && <button disabled={busy} onClick={async()=>{
                if(await act('ack-result',{sessionId:result.sessionId}))markPlace(rematch.area.id,rematch.site.id);
            }}>Mark {rematch.site.name} {rematch.area.kind==='road'?'on':'at'} {rematch.area.name}</button>}{errorNotice}</JourneySheet>}
        {talk&&site&&!activeScene&&!showInvitation&&!j.fight&&<JourneySheet key="say" kind="say" label={titleCase(panel)} onDismiss={dismissSheet}>
            <JourneyTalk name={shut?.name??site.name} place={area.name} face={face} busy={busy} choose={answer} close={dismissSheet}
                plan={error?{...talk,note:error,recorded:true}:talk}
                finish={()=>asked?setTopic(''):fights?beginFrom():close()}
                mark={canMark?{active:siteMarked,toggle:toggleSiteMark}:undefined}/>
        </JourneySheet>}
        {panel!=='world'&&!talk&&!activeScene&&!showInvitation&&!j.fight && <JourneySheet key={panel==='keepsake'?'foldout':'sheet'} kind={panel} label={panel==='keepsake'?'Illustrated route page':panel==='settings'?'Options':titleCase(panel)} onDismiss={dismissSheet}>
            <button className="journey-back" onClick={dismissSheet}>{menuPage&&panel!=='menu'?'Back to menu':'Back to the road'}</button>
            {panel==='menu'&&<JourneyMenu {...menuProps} selected={menuPage} portrait={companionPortrait}/>}
            {panel==='guide'&&<JourneyGuide {...menuProps} records={loadRecords} busy={busy} claim={()=>act('camp',{task:'mark'})}/>}
            {panel==='camp'&&<JourneyCampBook journey={j} choices={options} busy={busy} mark={menuProps.mark} close={close} visit={props.visit} canVisitHouse={props.canVisitHouse}
                run={body=>act('camp',body)}/>}
            {panel==='settings'&&<JourneyOptions options={fieldOptions}/>}
            {(panel==='bag'||panel==='shop')&&<JourneySupplies character={character} shop={panel==='shop'} order={shopOrder} shelf={shelf}
                party={j.party.filter(key=>choice(key)?.owned&&!choice(key)?.disabled)}
                openShop={()=>setPanel('shop')} openBag={()=>setPanel('bag')}/>}
            {panel==='traveler'&&<><h2>{peer}</h2>{area.kind==='road'&&roster?.travelers.some(p=>p.name===peer&&!p.busy)?
                <><button disabled={busy||!!inviteSent} onClick={async()=>{if(await act('invite',{target:peer}))setInviteSent('Invitation sent');}}>{inviteSent||'Challenge companions'}</button>
                {props.onWorldOpponent&&<button disabled={busy} onClick={()=>void props.onWorldOpponent?.(peer)}>Challenge to shinobi combat</button>}</>
                :<p>This traveler is unavailable for a challenge here.</p>}</>}
            {panel==='atlas'&&<JourneyAtlas journey={j} marked={marked} mark={markPlace} busy={busy}
                courier={async town=>{if(await act('courier',{town},true))close();}}/>}
            {panel==='companions'&&<JourneyCompanions journey={j} choices={options} pets={character.pets} art={travelers} portrait={companionPortrait} load={loadCompanions}
                arrange={(key,order)=>act('camp',{task:'arts',key,order})} favorite={key=>act('camp',{task:'favorite',key})}
                rename={{shards:character.fateShards??0,busy:shopOrder.busy,error:shopOrder.error,
                    save:async(pet,name)=>await shopOrder.rename(pet,name)&&!!await act('state')}}
                equip={(key,useGear,useTrait)=>act('camp',{task:'kit',key,useGear,useTrait})}
                recruit={async(recruit,restingKey)=>!!await act('recruit',{recruit,restingKey})}
                train={(area,site,trainee)=>{markPlace(area,site,trainee);close();}}
                busy={busy} swap={async(first,second)=>!!await act('swap',{first,second})}>
                {practiceHint}{practiceLink}
                {bowls&&<button type="button" onClick={()=>menuProps.mark(bowls.area,bowls.site)}><img src="/ui/icon-96/map.webp" width="23" height="23" alt=""/>Find party bowls</button>}
            </JourneyCompanions>}
            {panel==='keepsake'&&hasAllJourneyNotes(j)&&<><JourneyFieldKeepsake journey={j}/><button onClick={()=>setPanel('journal')}>Return to journal</button></>}
            {panel==='journal'&&<><h2>Journey journal</h2><TravelerCard journey={j} name={character.name} portrait={character.avatarImage}/><JourneyRouteBook journey={j} marked={marked} markPlace={markPlace} choices={options} unfoldNotes={()=>setPanel('keepsake')}/>
                {!!reply.progress.mainQuest.pactCompanionNames?.length&&<><h3>Companions named in the Court record</h3><p>{reply.progress.mainQuest.pactCompanionNames.join(' · ')}</p></>}
                {j.finalists&&<><h3>Tournament finalists</h3><ul>{j.finalists.map(key=>{
                    const owned=travelers.find(p=>'owned:'+p.id===key);
                    return <li key={key}>{owned?.nickname||owned?.name||j.finalistNames?.[key]||choice(key)?.name||key}{owned?' · Real-world Lv '+owned.level:' · '+companionOrigin(key)}</li>;
                })}</ul></>}
                {!!j.drillsWon?.length&&<><h3>Completed field drills</h3>{j.drillsWon.map(id=>{
                    const drill=journeyDrill(id);
                    return drill&&<button key={id} onClick={()=>{markPlace(id,drill.host);setPanel('atlas');}}>
                        Find {drill.name} · {journeyArea(id)?.name}</button>;
                })}</>}
                {roster?.area===area.id&&roster.travelers.length>0&&<><h3>Travelers here</h3>{roster.travelers.map(traveler=><button key={traveler.name}
                    onClick={()=>{setPeer(traveler.name);setInviteSent('');setPanel('traveler');}}>{traveler.name}{traveler.busy?' · Busy':''}</button>)}</>}
                {!j.lobbyReturn&&<button className="pact-refuge-link" onClick={()=>void commitAction('refuge',{},true)}>{returnLabel}</button>}
                {j.scenes.length>0&&<><h3>Conversations</h3><div className="pact-replays">
                    {j.scenes.map(id=><button type="button" key={id} onClick={()=>setReplay({id,page:0})}>
                        <img src="/ui/icon-96/scroll.webp" alt="" width="26" height="26"/>{events.get(id)?.name??id}
                    </button>)}
                </div></>}</>}
            {panel==='exit'&&<><h2>{j.closed?'Back at the Tower':'The Celestial Tower'}</h2>
                {j.closed&&j.finalists&&<JourneyTrainingRecord journey={j} grant={character.firstPactJourneyTraining} choices={options} portrait={companionPortrait}/>}
                {j.finalists&&!j.closed&&(area.id==='home'&&site?.kind==='tower'?<button onClick={async()=>{if(await act('interact',{site:'tower'}))close();}}>Close the crossing</button>:<p>The return threshold is inside the slipway house.</p>)}
                {j.veteran&&!j.lobbyReturn&&<button onClick={async()=>{if(await act('visit-lobby',{},true))close();}}>Tournament postgame</button>}
                {j.lobbyReturn&&<button onClick={async()=>{if(await act('resume-road',{},true))close();}}>Return to your journey</button>}
                <button onClick={onExit}>Leave the journey</button></>}
            {panel==='desk'&&(j.closed||j.veteran||reply.progress.mainStep==='complete'?<JourneyDesk progress={reply.progress} character={character} choices={options} portrait={companionPortrait} exhibition={reply.exhibition}
                busy={busy} manage={deskAction} fight={deskFight}/>:<><h2>Tournament registrar</h2><p>{j.finalists
                    ? '“I’ve recorded the result. Go on home. Your family’s waiting at the slipway.”'
                    : seals===6 && JOURNEY_ROUNDS[j.round]
                        ? '“You’re up against '+JOURNEY_ROUNDS[j.round].name+'. See the rail west of here? That’s where you meet.”'
                        : '“You need all six seals to take a place at the rail.”'}</p></>)}
            {(panel==='talk'||panel==='rest')&&site&&<>{panel==='talk'&&<><small>{area.name}</small><h2>{shut?.name??site.name}</h2><p>{lockText??message??(site.kind==='door'?'The road continues here.':district.landmark)}</p></>}
                {panel==='rest'&&<><h2>{site.name}</h2><p>{refugeText}</p></>}
                <JourneyFrontierTalk key={site.id} trading={topic==='barter'} journey={j} site={site} touch={touch} arts={partyArts} busy={busy}
                    act={action=>action==='frontier-open'?clearWay():takeTouch()} shop={()=>{openFieldPage('shop');setShelf(site.stock);}} trade={offer=>act('barter',{site:site.id,offer})}/></>}
            {panel==='talk'&&site&&<>
                {site.kind==='note'&&site.id==='field-note'&&openHere&&j.party.length>0&&<details>
                    <summary>Search with a companion</summary>
                    <p>Each element can uncover one clue here. Your partner already knows the art.</p>
                    <div className="journey-options">{j.party.map(key=>{
                        const pet=choice(key),element=journeySpecies(pet?.species??'')?.element;
                        const art=element&&fieldArt(element);
                        if(!pet||!art)return null;
                        const found=j.fieldFinds?.[area.id+'/'+site.id+'/'+element];
                        return <button key={key} disabled={busy||!!pet.disabled||!!found} onClick={()=>void commitAction('field-art',{site:site.id,helper:key})}>
                            {pet.name} · {art[0]}<small>{found?'Found by '+found.name:art[1]}</small>
                        </button>;
                    })}</div>
                </details>}
                {site.kind==='battle'&&candidate&&openHere&&!j.cleared.includes(candidate.id)&&journeyFightLockReason(j,candidate)&&
                    <p className="journey-lock-reason" role="note">{journeyFightLockReason(j,candidate)}</p>}
                {grovePet&&!grovePet.token&&<button disabled={busy} onClick={()=>void commitAction('wild',{area:GROVE_AREA,slot:0})}>Approach {wildSpeciesName(grovePet.template)}</button>}
                {remembered&&<details className="journey-directions"><summary>Remember our first match?</summary><p>{remembered.reply??remembered.line}</p></details>}
                {witnessErrand&&<details className="journey-directions">
                    <summary>{witnessErrand.step===0?'Can I give you a hand?':'Where do I go next?'}</summary>
                    <JourneyErrandLead lead={witnessErrand} marked={marked} markPlace={markPlace}/>
                </details>}
                {homeVisit && <JourneyHabitatVisit key={area.id} open={topic==='visit'} district={district.id} greeting={homeVisit}
                    traveling={j.party.includes('loan:habitat-'+district.id)}/>}
                {area.id==='home-bank' && site.id==='fen' && hasCompleteWildlifeJournal(j) && <FenWildlifeJournal journey={j} choices={options}/>}
                {referral&&<details className="journey-directions"><summary>{referral.question}</summary>
                    <p>{referral.directions}</p><button type="button" aria-pressed={referralMarked} onClick={markReferral}>
                        {referralMarked?'Remove destination mark':referral.mark}
                    </button></details>}
                {helpWanted&&
                    <fieldset className="journey-options"><legend>{site.passage==='pear-gate'?'Who will pull the loop while you lift the latch?':'Who will hold the brake while you lower the tiles?'}</legend>
                        {j.party.map(key=><button key={key} disabled={busy||!choice(key)||!!choice(key)?.disabled}
                            onClick={()=>void commitAction('open-passage',{site:site.id,helper:key})}>{choice(key)?.name??'Unavailable companion'}</button>)}
                    </fieldset>}
                {watching && (seen
                    ? <small role="status">Recorded in your wildlife journal</small>
                    : <>{watchers.length?<button disabled={busy} onClick={()=>void act('interact',{site:site.id,companion:watchers[0].key})}>Watch with {watchers[0].name}</button>
                        :<p>Bring a ready companion from the bowls.</p>}
                        {watchers.length>1&&<details className="journey-directions"><summary>Bring another companion</summary>
                            {watchers.slice(1).map(o=><button key={o.key} disabled={busy} onClick={()=>void act('interact',{site:site.id,companion:o.key})}>Watch with {o.name}</button>)}
                        </details>}</>)}
                {habitatBout&&<>
                    {habitatBout.invite&&<p>{habitatBout.invite}</p>}
                    <button disabled={busy||!challengers.length} onClick={beginFrom}>{habitatBout.label}</button></>}
                {fenBout&&<button disabled={busy} onClick={beginFrom}>Have a bout with Fen</button>}
                {sealPitch&&<>
                    <p>{sealPitch}</p>
                    <button onClick={()=>openFieldPage('shop')}>Browse Beast Seals</button></>}
                {canHelp && <button disabled={busy} onClick={()=>void act('interact',{site:site.id})}>{errand.action}</button>}
                {recordedHere
                    ? <small role="status">Recorded in your field journal</small>
                    : ['door','note','window'].includes(site.kind)&&entryLabel&&<button disabled={busy}
                        onClick={()=>answer({id:site.kind==='door'?'enter':'window',label:''})}>{entryLabel}</button>}</>}
            {(panel==='talk'||panel==='desk')&&site&&instructor&&<>
                {site.style!=='practice-post'&&<p>{repeatDrill?instructor.again:instructor.offer}</p>}<p>You fight with your shinobi loadout. A defeat sends you to the hospital.</p>
                <button disabled={busy} onClick={()=>void commitAction('drill',{site:site.id})}>{repeatDrill?'Repeat field drill':'Begin field drill'}</button></>}
            {panel==='rest'&&site&&<>
                <button disabled={busy} onClick={()=>void commitAction('interact',{site:site.id,rest:true})}>Rest here</button>
                {practiceLink}
                <button onClick={()=>prepareParty(j)}>Change party</button><button disabled={!j.party.length} onClick={()=>setPanel('growth')}>Spend Growth Points</button></>}
            {panel==='growth'&&atRefuge&&<JourneyTrainingBench journey={j} choices={options} busy={busy} portrait={companionPortrait}
                save={async(key,allocation)=>Boolean(await act('growth',{site:site?.id,key,allocation}))}
                reset={async key=>Boolean(await act('growth',{site:site?.id,key,reset:true}))}/>}
            {canMark&&<button type="button" aria-pressed={siteMarked} onClick={toggleSiteMark}>
                    {siteMarked?'Remove atlas mark':'Mark in atlas'}
                </button>}
            {battleBackdrop && <link rel="preload" as="image" href={battleBackdrop.bg} />}
            {(panel==='party'||panel==='formation')&&<>
                <header className="pact-formation" style={battleBackdrop?{
                    backgroundImage:'linear-gradient(90deg, #191513 8%, #281c14aa 48%, transparent), url("'+battleBackdrop.bg+'")',
                }:undefined}>
                    <small>{panel==='party'?'At the bowls':soloBout?'Friendly bout':again?'Practice':leadCount===1?'Singles':'Doubles'}
                        {panel==='formation'&&candidate&&<> · Opponent Lv {host?(member(host.key)?.level??1):candidate.level}</>}
                    </small>
                    <h2>{panel==='party'?'Choose your companions':candidate?.name}</h2>
                </header>
                {(panel==='party'||soloBout||!spoken)&&<p className={soloBout&&host?'journey-wildlife-heading':undefined}>{soloBout&&host&&<img src={companionPortrait(host)} width="60" height="60" alt=""/>}{panel==='party'?'Bring up to six companions from your roster or your Sanctuary. The first leads in singles, the first two in doubles. Those who stay behind keep their levels and learned arts.':roadPractice
                    ? practiceLine
                    : soloBout&&host?practiceGreeting:soloBout&&familiar&&order[0]===familiar.key?habitat.recognition.replace('{companion}',()=>familiar.name):keeperOpening}</p>}
                {roadPractice&&<p>{needsPractice?'These companions can catch up to journey level '+practiceLevel+' on a win.':
                    practiceRewards.length?'Your companions are caught up. Those who fight still earn practice XP.':'Your party has reached this route’s training limit.'}</p>}
                {panel==='party'&&<div className="journey-party-confirm"><span>{order.length} of {JOURNEY_PARTY_SIZE} selected</span>
                    <button data-pact-start disabled={busy||typeof partyDraft==='string'} onClick={()=>void commitAction('party',{site:site?.id,party:order})}>Confirm companions</button>
                </div>}
                {panel==='party'&&practiceHint}
                {panel==='party'&&j.party.length>0&&order.length===j.party.length&&order.every((id,i)=>id===j.party[i])&&
                    <button type="button" className="pact-train-link" disabled={busy} onClick={()=>setPanel('growth')}>
                        <img src="/ui/icon-96/upgrades.webp" width="24" height="24" alt=""/>Spend Growth Points
                    </button>}
                {matchLine&&<p>{matchLine}</p>}
                {health.line&&<p>{health.line}</p>}
                {panel==='formation'&&candidate?.kind==='round'&&j.cleared.includes(candidate.id)&&<p>You’ve won this round before. Win again to advance.</p>}
                {panel === 'formation' && candidate?.id === 'floodbell-keeper' &&
                    <section className="journey-keeper-opening" aria-label={candidate.name+'’s opening pair'}>
                        <h3>{candidate.name}’s opening pair</h3>
                        <dl>
                            <div><dt>Left · {titleCase(candidate.roles[0])}</dt><dd>Braces on the first order.</dd></div>
                            <div><dt>Right · {titleCase(candidate.roles[1])}</dt><dd aria-live="polite">Watches {choice(order[0])?.name ?? 'your first lead'}.</dd></div>
                        </dl>
                    </section>}
                {panel==='party'&&area.id===district.id+'-rest'&&<JourneyPartnerAtBowls district={district.id}
                    journey={j} choices={options} order={order} setOrder={setOrder} busy={busy}/>}
                {panel==='party'&&<details className="journey-roster-picker"><summary>Change companions</summary>
                    <p>Choose a companion to join you. Choose again to let them rest.</p>
                    <div className="pact-roster-filters" role="group" aria-label="Refuge roster">
                        {(['all','traveling','resting',...(j.camp?.favorites?.length?['favorites' as const]:[]),...(storage.total?['sanctuary' as const]:[])] as const).map(view=>{
                            const count=view==='sanctuary'?storage.total:view==='traveling'?order.length
                                :options.filter(o=>inRosterView(o,view)).length+(view==='all'?storage.total:0);
                            return <button type="button" key={view} aria-pressed={shownView===view} onClick={()=>setRosterView(view)}>
                                {{all:'All',traveling:'Traveling',resting:'Resting',favorites:'Favorites',sanctuary:'Sanctuary'}[view]} ({count})
                            </button>;
                        })}
                        <input type="search" aria-label="Search companions" placeholder="Name, element or role" value={rosterSearch}
                            onChange={e=>setRosterSearch(e.target.value)}/>
                    </div>
                    {!options.some(o=>!o.disabled&&!o.stored)&&!storage.loading&&<p>{storage.total?'Choose a companion from your Sanctuary to get started.'
                        :'Carry an available pet to get started. You can return to the Tower from the slipway house.'}</p>}
                    {options.some(o=>o.rarity==='standard')&&<p>Standard companions get +{JOURNEY_STANDARD_BASE_BONUS_PERCENT}% to all four base stats.</p>}
                    <div className="journey-options" role="group" aria-label="Available companions" ref={roster0}>{rosterRows.map((o,row)=>{
                    const slot=order.indexOf(o.key), selected=slot!==-1, picture=companionPortrait(o);
                    const ownership=(o.stored?'From your Sanctuary':'Owned')+(o.realLevel===undefined?'':' · Real-world Lv '+o.realLevel);
                    return <button key={o.key} data-stored={shelfShown&&o.stored?row-(rosterRows.length-storage.rows.length):undefined} disabled={!selected&&(!!o.disabled||order.length>=JOURNEY_PARTY_SIZE)} aria-pressed={selected}
                        onClick={()=>setOrder(selected?order.filter(k=>k!==o.key):[...order,o.key])}>
                        {picture&&<img src={picture} loading="lazy" width="44" height="44" alt=""/>}
                        <span><strong>{o.name}</strong><small>{o.disabled??(o.owned?ownership:companionOrigin(o.key))}</small>
                        {!o.disabled&&<small>{o.battleStyle && o.battleStyle+' · '}Journey Lv {member(o.key)?.level??1}</small>}</span>
                        <b aria-hidden="true" className="pact-order-mark">{selected ? slot+1 : '+'}</b>
                    </button>;
                })}</div><p className="pact-roster-empty" role="status">{shelfShown&&storage.loading?'Checking the Sanctuary…':'No companions match this view.'}</p>
                    {shelfShown&&storage.failed&&<p role="alert">Your Sanctuary companions did not load. <button type="button" onClick={storage.retry}>Try again</button></p>}
                    {shelfShown&&storage.more&&!storage.failed&&<button type="button" disabled={storage.loading}
                        onClick={()=>{shownRows.current=storage.rows.length;storage.loadMore();}}>Show more companions</button>}</details>}
                {soloBout ? <fieldset><legend>{host?'Choose a sparring partner':'Choose one companion'}</legend>
                    <div className="journey-companion-picker">{challengers.map(key=>{
                        const pet=choice(key),portrait=companionPortrait(pet);
                        return <button key={key} disabled={busy||!pet||!!pet.disabled} aria-pressed={order[0]===key} onClick={()=>chooseSolo(key)}>
                            {portrait&&<img src={portrait} alt="" width="42" height="42"/>}
                            <span><strong>{pet?.name??'Unavailable companion'}</strong><br/><small>{pet?.battleStyle}<br/>Lv {member(key)?.level??1}{teamHealth(key)}</small></span>
                        </button>;
                    })}</div>
                    {projectedLevels[0]&&<small role="status">{choice(projectedLevels[0].key)?.name} on a win · Lv {projectedLevels[0].to}</small>}
                </fieldset> : <ol className="journey-team" aria-label="Your formation">{order.map((key,i)=>{
                    const o=choice(key), portrait=companionPortrait(o);
                    const gain=projectedLevels.find(row=>row.key===key);
                    const practice=practiceRewards.find(row=>row.key===key);
                    return <li key={key} data-lead={i<leadCount||undefined}>
                        {portrait&&<img src={portrait} alt=""/>}
                        <div><strong>{o?.name??'Unavailable companion'}</strong>
                        <small>{i<leadCount?'Lead '+(i+1):'Reserve '+(i-leadCount+1)} · Journey Lv {member(key)?.level??1}{teamHealth(key)}<span className="pact-origin"> · {o?companionOrigin(key):'Unavailable'}</span></small>
                        {o?.battleStyle&&<small>{o.battleStyle}</small>}
                        {gain&&<small className="pact-win-gain">
                            {gain.to>gain.from ? <span>On a win · Lv {gain.to}</span> : 'On a win'} · +{gain.gained.toLocaleString('en-US')} XP
                        </small>}
                        {!gain&&practice&&<small className="pact-win-gain">Switch in to earn {practice.gained.toLocaleString('en-US')} XP on a win</small>}
                        {panel==='party'&&o?.owned&&o.realLevel!==undefined&&<small>Real-world Lv {o.realLevel}</small>}
                        {panel==='party'&&o?.disabled&&<small>{o.disabled}</small>}
                        {firstFinal&&o&&<small>{!o.owned?'Journey only':o.training?<JourneyTrainingLevels training={o.training}/>:o.realLevel!==undefined?'Real-world Lv '+o.realLevel:'Owned companion'}</small>}</div>
                {panel==='party'&&(!o||o.disabled)?<button aria-label={'Remove '+(o?.name??'unavailable companion')} onClick={()=>setOrder(order.filter(k=>k!==key))}>Remove</button>:
                    <><button aria-label={'Move '+o?.name+' earlier'} disabled={!i} onClick={()=>reorder(i,-1)}>↑</button><button aria-label={'Move '+o?.name+' later'} disabled={i===order.length-1} onClick={()=>reorder(i,1)}>↓</button></>}</li>;})}</ol>}
                {((panel==='party'&&!j.closed&&!j.finalists)||firstFinal)&&<p>First completion trains the owned pets in your winning party by up to ten real-world levels.</p>}
                {firstFinal&&entrants.some(key=>choice(key)?.stored)&&<p>A companion from your Sanctuary receives its real-world training when it returns to your carried roster.</p>}
                {typeof partyDraft==='string'&&<p role="status">{storage.total||options.some(o=>!o.disabled)?partyDraft:'Carry an available pet, then return to the bowls.'}</p>}
                {formationNeedsRefuge&&<p role="status">A companion is unavailable. Return to your refuge to change party.</p>}
                {panel==='formation'&&<div className="pact-match-actions">
                    <button data-pact-start className="pact-action" disabled={busy||!validJourneyPartySize(order.length)||formationNeedsRefuge}
                        onClick={()=>void startBattle()}>{busy?'Preparing…':soloBout?'Begin bout':again?'Begin practice':'Begin battle'}</button>
                    {(formationNeedsRefuge || ((site?.forced||site?.watch)&&candidate&&!j.cleared.includes(candidate.id)))&&
                        <button className="pact-retreat" aria-label={returnLabel} disabled={busy} onClick={()=>void commitAction('refuge',{},true)}>
                            Return to refuge{refuge && <small>{refuge.name}</small>}
                        </button>}
                </div>}
                {panel==='party'&&practiceRoad&&typeof partyDraft!=='string'&&<button disabled={busy} onClick={async()=>{
                    if(await commitAction('party',{site:site?.id,party:order}))findPractice();
                }}>Confirm and find {practiceRoad.handlers[0].name}</button>}</>}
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
                close();await act('answer',{from:invitation.from,expires:invitation.expires,accept});
            }}>{accept?'Accept challenge':'Decline'}</button>)}{errorNotice}</JourneySheet>}
    </main>;
}
