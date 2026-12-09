import {lazy,Suspense,useCallback,useEffect,useRef,useState} from 'react';
import {displayPlayerName} from '../../../../shared/player-name';
import {COMMON_DONATION_IDS,RARE_DONATION_IDS,MAX_DONATION_PER_ACTION,donationPoints} from '../../../../shared/clan-objective-donations';
import {CLAN_OBJECTIVE_SHARE_MIN,clanObjectiveBoostText,clanObjectiveRewardText,clanObjectiveTierLabel,type ClanObjectiveView} from '../../../../shared/clan-objectives';
import {GATHER_NAMES} from '../../../../shared/gathering-materials';
import {CLAN_SCROLL_USES} from '../../../../shared/clan-jutsu';
import type {BattleHistoryEntry,Character,VersionedCharacterCommit} from '../../types/character';
import {gameToast} from '../GameToast';
import {showClanObjectiveCredit} from '../../lib/clan-objective-toast';
import {inventoryItemStacks} from '../../lib/items';
import {fetchTowerState,submitTowerActionWithLostResponseRetry,type TowerSession} from '../../lib/towers-api';
import {gameConfirm} from '../GameAlert';
import {ClanHallTierArt} from '../ClanHallTierArt';
import {clanHallTierFor} from '../../lib/clan-math';
import {ClanBladePanel} from './ClanBladePanel';

/*
 * The clan objective on the Overview tab (docs/clan-objectives-plan.md): three
 * bars and your share, donations, the contributor board, the finale lobby and
 * fight, or the board leadership picks from. All text comes from the server view.
 */
const BattleTowerFight=lazy(()=>import('../../screens/BattleTowerFight').then(m=>({default:m.BattleTowerFight})));
const API='/api/clan/objective',DONATION_IDS:string[]=[...COMMON_DONATION_IDS,...RARE_DONATION_IDS];
const daysLeft=(until:number,now:number)=>{const d=Math.max(1,Math.ceil((until-now)/86_400_000));return `${d} more ${d===1?'day':'days'}`;};
const itemName=(id:string)=>GATHER_NAMES[id]??(id==='gather-river-fish'?'River Fish':id);
// The grant fields are read defensively, since a cached view may predate them.
type View=ClanObjectiveView;
type Reply={error?:string;character?:Character;_saveVersion?:number;view?:View;runId?:string;session?:TowerSession;clanObjectiveCredit?:unknown;objectiveEvent?:{text:string};
    payout?:{mine?:Parameters<typeof clanObjectiveRewardText>[0]}|null};
async function call(input:Record<string,unknown>,retryable=false):Promise<Reply>{
    let res:Response;
    try{res=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});}
    catch{throw new Error('The clan objective could not be reached. Try again.');}
    const data=await res.json().catch(()=>({})) as Reply;
    // A settle the server never confirmed must throw so the fight screen offers a retry.
    if(!res.ok&&(!retryable||res.status>=500||res.status===429))throw Object.assign(new Error(data.error??'The clan objective could not update.'),{data});
    return data;
}

export function ClanObjectiveCard({character,onVersionedCharacter,sharedImages,onRecordBattle,onInventory,clanLevel,hallTier}:{character:Character;onVersionedCharacter:VersionedCharacterCommit;sharedImages?:Record<string,string>;onRecordBattle?:(entry:BattleHistoryEntry)=>void;onInventory?:()=>void;clanLevel:number;hallTier?:unknown}){
    const [view,setView]=useState<View|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
    const [fight,setFight]=useState<{runId:string;session:TowerSession}|null>(null);
    const [itemId,setItemId]=useState(DONATION_IDS[0]!),[count,setCount]=useState(2);
    const alive=useRef(true),pending=useRef<Record<string,unknown>|null>(null);
    const reload=useCallback(async()=>{
        try{const res=await fetch(API,{cache:'no-store'}),data=await res.json();if(!res.ok)throw new Error(data.error);if(alive.current){setView(data.view);setError('');}}
        catch(err){if(alive.current)setError(err instanceof Error&&err.message?err.message:'The clan objective could not load.');}
    },[]);
    useEffect(()=>{alive.current=true;const t=window.setTimeout(()=>void reload(),0);return()=>{alive.current=false;window.clearTimeout(t);};},[reload]);
    const run=view?.run??null,finale=view?.finale??null,open=!!run?.finaleOpen&&run.status!=='won';
    // While the finale is open, refresh who is ready and whether a fight began.
    useEffect(()=>{
        if(!open||fight)return;
        const t=window.setInterval(()=>{if(document.visibilityState==='visible')void reload();},15_000);
        return()=>window.clearInterval(t);
    },[open,fight,reload]);

    async function act(input:Record<string,unknown>){
        if(busy)return;setBusy(true);setError('');
        try{
            const data=await call(input);
            if(data.character&&Number.isFinite(data._saveVersion))onVersionedCharacter(data.character,data._saveVersion!);
            if(input.action==='donate'){
                pending.current=null;
                // The donate reply carries the view, not a credit: name what this donation added.
                const r=data.view?.run;
                if(r&&!data.clanObjectiveCredit)showClanObjectiveCredit({clanObjectiveCredit:{objectiveName:r.name,bars:r.bars.map((b,i)=>({label:b.label,added:b.mine-(run?.bars[i]?.mine??0)}))}});
            }
            if(data.runId&&data.session)setFight({runId:data.runId,session:data.session});
            if(data.view&&alive.current)setView(data.view);
        }catch(err){
            if(input.action==='donate'&&(err as {data?:{refunded?:boolean}}).data?.refunded)pending.current=null;
            if(alive.current)setError(err instanceof Error?err.message:'The clan objective could not update.');
        }finally{if(alive.current)setBusy(false);}
    }
    async function donate(){
        // The same request id is reused until it settles, so a retry never takes items twice.
        if(!pending.current){
            if(!await gameConfirm(`Donate ${count} ${itemName(itemId)}? They are consumed.`,{title:'Donate'}))return;
            pending.current={action:'donate',itemId,count,requestId:`clan-objective-${crypto.randomUUID().replaceAll('-','')}`};
        }
        await act(pending.current);
    }
    async function enter(runId:string){
        setBusy(true);setError('');
        try{const session=await fetchTowerState(runId,character.name);if(alive.current)setFight({runId,session});}
        catch(err){if(alive.current)setError(err instanceof Error?err.message:'The finale could not open.');}
        finally{if(alive.current)setBusy(false);}
    }

    if(fight)return <Suspense fallback={<p role="status">Loading the finale…</p>}><BattleTowerFight character={character} sharedImages={sharedImages}
        runId={fight.runId} initialSession={fight.session} stateFn={fetchTowerState} actionRetryFn={submitTowerActionWithLostResponseRetry}
        settleFn={async(runId)=>{const r=await call({action:'finale-settle',runId},true);
            // The clan's result, then what the win paid this member.
            const share=clanObjectiveRewardText(r.payout?.mine);
            if(r.objectiveEvent?.text)gameToast(share?`${r.objectiveEvent.text} ${share}`:r.objectiveEvent.text,{kind:'objective'});return r;}}
        settleOnAnyDone onVersionedCharacter={onVersionedCharacter} onRecordBattle={onRecordBattle}
        onExit={()=>{setFight(null);void reload();}}/></Suspense>;

    const me=character.name.toLowerCase().replace(/[^a-z0-9_-]/g,'');
    // The server keys members by account slug; show the name they chose.
    const nameOf=(slug:string)=>view?.names?.[slug]??displayPlayerName(slug);
    const hall=clanHallTierFor(clanLevel,hallTier);
    const head=(title:string,sub:string,refresh:boolean)=><div className="cobj-t"><ClanHallTierArt name={hall.name} icon={hall.icon}/>
        <div><p className="act-label">Clan objective · {hall.name}</p><h3>{title}</h3><p className="hint">{sub}</p></div>
        {refresh&&<button disabled={busy} onClick={()=>void reload()}>Refresh</button>}</div>;
    const owned=inventoryItemStacks(character,[]).find(s=>s.itemId===itemId)?.count??0,worth=donationPoints(itemId,count);
    const others=finale?.ready.filter(n=>n!==me).length??0;
    const boost=view?.boost,scrolls=view?.scrolls??[],trophies=view?.trophies??[];
    const board=(entries:View['board'],label:string,confirm:boolean)=><ul>{entries.map(e=><li key={e.id}>
        <div><strong>{e.name}</strong><span>{e.tagline}</span>{!confirm&&<small>{e.payoffText}</small>}{e.locked&&e.lockReason&&<small>{e.lockReason}</small>}</div>
        {view?.canPick&&<button disabled={busy||e.locked} onClick={async()=>{if(confirm&&!await gameConfirm('Switching clears every bar. Switch anyway?',{title:'Switch objective'}))return;void act({action:'pick',objectiveId:e.id});}}>{e.locked?'Locked':label}</button>}
    </li>)}</ul>;

    return <section className="clan-overview-section cobj" aria-label="Clan objective">
        {error&&<p role="alert" className="clan-overview-error">{error}</p>}
        {!view&&!error&&<p role="status">Loading the clan objective…</p>}
        {/* The objective's own header leads; the clan's live rewards follow it. */}
        {view&&(run?head(run.name,run.tagline,true)
            :head(view.canPick?'Choose this week’s objective':'Waiting for the leader to pick','Every member fills three bars by playing the way they like. When all three are full, the clan wins a finale fight together.',false))}
        {view?.beast&&<p className="cobj-f" role="status">
            <strong>{view.beast.name} is sealed</strong> · every built clan building counts {view.beast.tails} {view.beast.tails===1?'level':'levels'} higher for {daysLeft(view.beast.until,view.serverNow)}.
            {view.beast.host?` Beast Host: ${nameOf(view.beast.host)}${view.beast.host===me?' (you)':''}, wearing the Beast Cloak in PvE party fights for ${daysLeft(view.beast.hostUntil??view.beast.until,view.serverNow)}.`:''}
        </p>}
        {!!(boost||scrolls.length||trophies.length)&&<div className="cobj-f">
            {boost&&<p>{clanObjectiveBoostText(boost,view!.serverNow)}</p>}
            {scrolls.map(s=><p key={s.id}><strong>{s.name}</strong> · {s.usesLeft}/{CLAN_SCROLL_USES} uses · {daysLeft(s.until,view!.serverNow)} · {s.worn?'worn':'not worn'}</p>)}
            {scrolls.length>0&&onInventory&&<button onClick={onInventory}>Open inventory</button>}
            {trophies.length>0&&<p>Trophy wall: {trophies.map(t=>t.label).join(' · ')}</p>}
        </div>}
        {view?.blade&&<ClanBladePanel blade={view.blade} canStyle={!!view.canStyleBlade} busy={busy} nameOf={nameOf} onStyle={s=>void act({action:'blade-style',...s})}/>}
        {view?.blade2&&<ClanBladePanel blade={view.blade2} canStyle={!!view.canStyleBlade} busy={busy} nameOf={nameOf} onStyle={s=>void act({action:'blade-style',...s})}/>}
        {view&&!run&&<>{board(view.board,'Pick',false)}</>}
        {run&&<>
            <div className="cobj-g">{run.bars.map(b=><div key={b.key} className="cobj-b">
                <div className="cobj-h"><strong>{b.label}</strong><span>{b.total} / {b.size}</span></div>
                <progress aria-label={`${b.label} progress`} value={b.total} max={b.size}/>
                <small>{b.hint} · <span className="nw">Your share {b.mine} / {run.memberCap}</span></small>
            </div>)}</div>
            <p className="cobj-f" role="status">{run.status==='won'?`Won · ${run.payoffText}`:open?`Finale ready: ${run.finaleText}`:'Finale: locked until all 3 bars are full.'}</p>
            {run.status==='won'&&clanObjectiveRewardText(run.myReward)&&<p className="cobj-f"><strong>{clanObjectiveRewardText(run.myReward)}</strong></p>}
            {run.status==='won'&&!run.myReward&&(run.me?.points??0)<CLAN_OBJECTIVE_SHARE_MIN&&<p className="hint">You earned no share of this win: a share starts at {CLAN_OBJECTIVE_SHARE_MIN} points.</p>}
            {run.status==='won'&&view?.canPick&&<><h4>Choose the next objective</h4>{board(view.board,'Pick',false)}</>}
            {open&&finale&&<div className="cobj-g">{finale.active
                ?finale.active.party.includes(me)
                    ?<button disabled={busy} onClick={()=>void enter(finale.active!.towerRunId)}>Enter the finale</button>
                    :<p>Fighting now: {finale.active.party.map(nameOf).join(', ')}.</p>
                :<>
                    <p>{finale.ready.length?`Ready: ${finale.ready.map(nameOf).join(', ')}.`:'Nobody is ready yet.'} Up to 4 fight together; a lone fighter gets one AI ally.</p>
                    {finale.last&&!finale.last.won&&<p className="hint">The last attempt failed. The bars stay full, so try again.</p>}
                    <div className="menu">
                        <button disabled={busy} onClick={()=>void act({action:finale.imReady?'finale-unready':'finale-ready'})}>{finale.imReady?'Not ready':'I’m ready'}</button>
                        <button disabled={busy} onClick={()=>void act({action:'finale-start'})}>{others?`Start with ${others+1}`:'Start the finale'}</button>
                    </div>
                </>}</div>}
            {run.takesDonations&&run.status==='filling'&&<div className="clan-project-form">
                <label>Material<select value={itemId} onChange={e=>{setItemId(e.target.value);pending.current=null;}}>{DONATION_IDS.map(id=><option key={id} value={id}>{itemName(id)}</option>)}</select></label>
                <label>Quantity<input type="number" min={1} max={MAX_DONATION_PER_ACTION} value={count} onChange={e=>{setCount(Math.max(1,Math.min(MAX_DONATION_PER_ACTION,Math.floor(Number(e.target.value)||1))));pending.current=null;}}/></label>
                <button disabled={busy||count>owned||worth<1} onClick={()=>void donate()}>{busy?'Donating…':`Donate (+${worth})`}</button>
                <small>{owned} held · common 1 point per 2, rare 5 each</small>
            </div>}
            <h4>Contributors · {run.contributors.length}</h4>
            {run.contributors.length?<ol>{run.contributors.map((c,i)=><li key={c.name} className={c.name===me?'me':undefined}>
                <span>#{i+1}</span><strong>{nameOf(c.name)}</strong><span>{c.points} pts</span><em>{clanObjectiveTierLabel(c.tier)}</em>
            </li>)}</ol>:<p className="hint">No points yet. Each bar above says what fills it.</p>}
            {run.me&&run.me.rank>10&&<p className="hint">You · #{run.me.rank} · {run.me.points} pts</p>}
            {view?.canPick&&run.status==='filling'&&<details><summary>Switch objective</summary>
                {board(view.board.filter(e=>e.id!==run.objectiveId),'Switch',true)}</details>}
        </>}
    </section>;
}
