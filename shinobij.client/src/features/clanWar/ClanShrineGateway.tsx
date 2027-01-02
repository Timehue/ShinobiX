import { ShrineCourtyard, ShrineHeader } from '../warShrine/ShrineCourtyard';
import '../warShrine/shrine-marker.css';
/* eslint-disable react-hooks/set-state-in-effect -- physical room and campaign polling */
import {useCallback,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {cwPollWars,cwQueueAction,warmClanWarActions,type ClanShrineRoomView,type CwWar,type CwChallenge} from '../../lib/clan-war-api';
import {visiblePoll} from '../../lib/poll';
import {shrineKeyStep,shrineTileToward,shrineApproachStep,useHeldMovementKey} from '../../lib/held-movement-keys';
import {formatPetTimer} from '../../lib/utils';
import {clanWarPlayerKey} from '../../../../shared/clan-war-campaign';
import {setSectorReopen} from '../../lib/sector-return';
import type {Character} from '../../types/character';
import {ClanWarCampaignPanel} from '../../components/ClanWarCampaignPanel';
import './clan-shrine.css';

const REOPEN='clan.shrineReopen';
export function ClanShrineGateway({character,sector,present,blocked,sharedImages,onLaunchBattle,onRoomOpen}:
    {character:Character;sector:number;present:boolean;blocked:boolean;sharedImages:Record<string,string>;
        onLaunchBattle?:(challenge:CwChallenge,warId:string)=>void;
        /** The room covers the world: the map pauses its drawing while this is true, as it does under the village war shrine. */
        onRoomOpen:(open:boolean)=>void}) {
    const [wars,setWars]=useState<CwWar[]>([]),[now,setNow]=useState(()=>Date.now()),[open,setOpen]=useState<{warId:string;index:number}|null>(null);
    useEffect(()=>visiblePoll(async()=>{const next=await cwPollWars();if(next)setWars(next);setNow(Date.now());},15_000,0.1,{immediate:true}),[]);
    const relevant=wars.filter(war=>war.clans.includes(character.clan??'')&&!war.endedAt&&war.campaignView?.eligible);
    const entrances=relevant.flatMap(war=>war.campaignView!.shrines.filter(window=>window.sector===sector&&now<window.closesAt).slice(0,1).map(window=>({war,window})));
    // The slower campaign poll discovers new windows. Only a marker on this map
    // needs a local clock to count down and retire at the closing time.
    const hasMarker=entrances.length>0;
    useEffect(()=>{
        if(!hasMarker)return;
        setNow(Date.now());
        const timer=setInterval(()=>setNow(Date.now()),1000);
        return()=>clearInterval(timer);
    },[hasMarker,sector]);
    const enterable=present&&entrances.some(entry=>entry.window.state==='open');
    useEffect(()=>{if(enterable)warmClanWarActions();},[enterable]);
    useEffect(()=>{
        if(!present||blocked||open)return;
        try{const value=JSON.parse(sessionStorage.getItem(REOPEN)??'null') as {warId?:string;index?:number}|null;
            const entrance=entrances.find(entry=>entry.war.id===value?.warId&&entry.window.index===value?.index&&entry.window.state==='open');
            if(entrance){sessionStorage.removeItem(REOPEN);setOpen({warId:entrance.war.id,index:entrance.window.index});}
        }catch{/* The entrance still works if navigation storage is unavailable. */}
    },[present,blocked,open,entrances]);
    const selected= open?relevant.find(war=>war.id===open.warId&&war.campaignView?.shrines.some(entry=>entry.index===open.index)):undefined;
    // WorldMap passes its state setter, which React keeps stable, so this runs only when the room opens or closes.
    const roomOpen=!!(selected&&open);
    useEffect(()=>{if(!roomOpen)return;onRoomOpen(true);return()=>onRoomOpen(false);},[roomOpen,onRoomOpen]);
    return <>{entrances.map(({war,window},index)=>{const status=window.state==='open'?'Open now':`Opens in ${formatPetTimer(Math.max(1e3,window.opensAt-now))}`;
        return <button key={`${war.id}:${window.index}`} type="button" className="clan-shrine-entrance shrine-marker"
        data-open={window.state==='open'} style={{left:`${50+(index-(entrances.length-1)/2)*22}%`}} disabled={!present||blocked||window.state!=='open'}
        aria-label={`Clan Golden Shrine · ${window.state==='open'?'Open now':'Opens soon'}`}
        title={!present?`Travel to Sector ${sector} to enter.`:`${war.clans.join(' vs ')} · ${status}`}
        onClick={()=>setOpen({warId:war.id,index:window.index})}><img src="/ui/village-war/war-shrine-landmark-gold-v1.webp" alt="" draggable={false}/><span>Clan Golden Shrine<small>{status}</small></span></button>;})}
        {roomOpen&&createPortal(<ClanShrineRoom character={character} initialWar={selected} index={open.index} sharedImages={sharedImages}
            onExit={()=>setOpen(null)} onLaunchBattle={onLaunchBattle}/>,document.body)}</>;
}
function ClanShrineRoom({character,initialWar,index,sharedImages,onExit,onLaunchBattle}:
    {character:Character;initialWar:CwWar;index:number;sharedImages:Record<string,string>;onExit:()=>void;
        onLaunchBattle?:(challenge:CwChallenge,warId:string)=>void}) {
    const [war,setWar]=useState(initialWar),[room,setRoom]=useState<ClanShrineRoomView>(),[error,setError]=useState(''),[busy,setBusy]=useState(false),[now,setNow]=useState(()=>Date.now());
    const entered=useRef(false),pending=useRef(false),mounted=useRef(false),dialog=useRef<HTMLDialogElement>(null),walkPending=useRef(false);
    const leaving=useRef(false),offset=useRef(0);
    // One step is in flight at a time and the latest tap waits behind it. The
    // avatar shows on the step's tile at once, not a round trip later, and a
    // poll whose request overlapped any step cannot pull it back.
    const queued=useRef<number|null>(null),steps=useRef(0),[stepping,setStepping]=useState<number|null>(null);
    const leaveTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
    const refresh=useCallback(async()=>{
        // A poll that starts mid-step can reach the queue lock before the step and answer with the old tile.
        if (pending.current || leaving.current) return;
        pending.current = true;
        const sent = walkPending.current ? -1 : steps.current;
        try {
            const result = await cwQueueAction({ warId: initialWar.id, action: entered.current ? 'shrine-state' : 'shrine-enter', scope: 'shrine', windowIndex: index });
            if (!mounted.current || leaving.current) {
                if (!entered.current && result.room) void cwQueueAction({ warId: initialWar.id, action: 'shrine-leave', scope: 'shrine', windowIndex: index });
                return;
            }
            if (!result.ok) { setError(result.error ?? 'The shrine could not be reached.'); return; }
            entered.current = true;
            if (result.war) setWar(previous => result.war!.updatedAt >= previous.updatedAt ? result.war! : previous);
            if (result.room && steps.current === sent && !walkPending.current) setRoom(result.room);
            offset.current = (result.serverNow ?? Date.now()) - Date.now();
            setNow(Date.now() + offset.current);
            setError('');
        }finally{pending.current=false;}
    },[index,initialWar.id]);
    useEffect(()=>{
        if(leaveTimer.current!==undefined){clearTimeout(leaveTimer.current);leaveTimer.current=undefined;}
        mounted.current=true;const element=dialog.current;if(element&&!element.open){element.showModal();
            // Start on the courtyard, so the arrow keys walk at once (on a button they move focus).
            element.querySelector<HTMLElement>('[role=group]')?.focus({preventScroll:true});}
        const stop=visiblePoll(refresh,5_000,0.1,{immediate:true}),timer=setInterval(()=>setNow(Date.now()+offset.current),1000);
        return()=>{mounted.current=false;stop();clearInterval(timer);element?.close();
            // Strict Mode immediately remounts the same room effect. Only a real
            // departure sends leave; an admitted battle retains its server visit.
            if(entered.current&&!leaving.current)leaveTimer.current=setTimeout(()=>{void cwQueueAction({warId:initialWar.id,action:'shrine-leave',scope:'shrine',windowIndex:index});},0);};
    },[initialWar.id,index,refresh]);
    const mine=clanWarPlayerKey(character.name),window=war.campaignView!.shrines.find(entry=>entry.index===index)!,me=room?.players.find(player=>player.name===mine);
    const active=war.campaignView!.matches.some(match=>match.scope==='shrine'&&match.windowIndex===index&&match.status==='active');
    const closed = now >= window.closesAt, own = stepping ?? me?.tile ?? 0;
    const locked = busy || active || stepping !== null || !!me?.inBattle;
    const held=useHeldMovementKey();
    async function leave() {
        if (leaving.current || locked) return;
        leaving.current = true;
        if (!entered.current) { onExit(); return; }
        setBusy(true);
        const result = await cwQueueAction({ warId: war.id, action: 'shrine-leave', scope: 'shrine', windowIndex: index });
        if (!mounted.current) return;
        if (result.ok || error || closed) onExit();
        else {
            leaving.current = false;
            setBusy(false);
            setError(result.error ?? 'Could not leave the shrine.');
        }
    }
    async function walk(tile: number) {
        if (!me || busy || active || closed || me.inBattle || leaving.current) return;
        queued.current = tile;
        if (walkPending.current) return;
        walkPending.current = true;
        let from = me.tile;
        try {
            while (mounted.current && queued.current !== null) {
                const next = shrineApproachStep(from, queued.current);
                if (next < 0) break;
                setStepping(next);
                steps.current++;
                const response = await cwQueueAction({ warId: war.id, action: 'shrine-walk', scope: 'shrine', windowIndex: index, tile: next });
                if (!mounted.current || !response.ok || !response.room) break;
                setRoom(response.room);
                setError('');
                const player = response.room.players.find(p => p.name === mine);
                if (player?.tile !== next || player.inBattle) break;
                from = next;
                if (queued.current === next) {
                    const ahead = shrineTileToward(held.current, next);
                    queued.current = ahead >= 0 ? ahead : null;
                }
            }
        } finally {
            walkPending.current = false;
            queued.current = null;
            if (mounted.current) setStepping(null);
        }
    }
    function launch(challenge:CwChallenge,warId:string){
        try{sessionStorage.setItem(REOPEN,JSON.stringify({warId,index}));setSectorReopen(window.sector??null);}catch{/* Navigation remains available. */}
        onLaunchBattle?.(challenge,warId);
    }
    return <dialog ref={dialog} className="clan-shrine-dialog" aria-label="Clan golden shrine interior" onCancel={event=>{event.preventDefault();void leave();}}>
        <section className="clan-shrine-room" onKeyDown={event=>{
            // Anywhere in the room, so WASD and the arrows work without first focusing the courtyard.
            const tile=me?shrineKeyStep(event,held,own):-1;if(tile>=0)void walk(tile);
        }}>
            <ShrineHeader clan sector={window.sector} closesAt={window.closesAt} now={now} locked={locked} leave={() => void leave()} />
            {error && <div className="shrine-warning"><p role="alert">{error}</p>
                {!closed && <button type="button" disabled={locked} onClick={() => { entered.current = false; void refresh(); }}>Re-enter shrine</button>}
            </div>}
            <div className="war-shrine-room-body clan-shrine-layout">
                <ShrineCourtyard clan character={character} sharedImages={sharedImages} players={room?.players ?? []}
                    me={me} stepping={stepping} disabled={busy || active || closed || !!me?.inBattle} walk={tile => void walk(tile)} />
                <aside className="shrine-command" aria-label="Clan shrine matchmaking">
                    {room ? <ClanWarCampaignPanel war={war} name={character.name} clanName={character.clan ?? ''} scope="shrine" windowIndex={index}
                        onRefresh={refresh} onLaunchBattle={launch} /> : !error && <p role="status">Entering the shrine…</p>}
                </aside>
            </div>
        </section></dialog>;
}
