import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BuildingAction, BuildingReceipt } from '../../../shared/sector-building-types';
import { isPlayableWildSector } from '../../../shared/sector-geo';
import type { VersionedCharacterCommit } from '../types/character';
import { requestBuildings } from './sector-building-api';
import { newIntentId } from './economy-request-intent';
import { isCoveredByCombat, subscribeCombatCover } from './combat-cover';
import { mergeBuildingView, type BuildingCache } from './sector-building-cache';

// Keep one order per player while a counter is closed, covered by combat or
// remounted. Only a deliberate retry can send that same order again.
const unconfirmed = new Map<string, BuildingAction>();
const retryNote = 'A counter order is still unconfirmed. Retry the original request before starting new work.';

export function useSectorBuildings(player:string,sector:number,commit:VersionedCharacterCommit){
    const[entry,setEntry]=useState<BuildingCache>({player,details:{},version:-1});
    const[error,setError]=useState(''),[busy,setBusy]=useState(false),[receipt,setReceipt]=useState<BuildingReceipt>();
    const account = player.trim().toLowerCase();
    const [pending, setPending] = useState(() => unconfirmed.get(account));
    const inspection = useRef(0);
    const live=useRef({player,sector,commit}),mounted=useRef(true),inFlight=useRef(false);
    useLayoutEffect(()=>{live.current={player,sector,commit};},[player,sector,commit]);
    useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
    const accept=(view:NonNullable<Awaited<ReturnType<typeof requestBuildings>>['view']>,name:string)=>setEntry(old=>mergeBuildingView(old,view,name));
    useEffect(()=>{
        if(!isPlayableWildSector(sector)&&sector!==99&&sector!==101)return;
        let alive=true,timer=0,revision=0,pendingRead:AbortController|undefined;
        const stop=()=>{revision++;clearTimeout(timer);pendingRead?.abort();};
        const load=async()=>{
            if(!alive||document.hidden||isCoveredByCombat())return;
            const request=++revision;pendingRead=new AbortController();
            try{const result=await requestBuildings(player,sector,pendingRead.signal);if(alive&&request===revision&&result.ok&&result.view)accept(result.view,player);}catch{/* Scene removal cancels quietly. */}
            if(alive&&request===revision&&!document.hidden&&!isCoveredByCombat())timer=window.setTimeout(load,20_000);
        };
        const visibility=()=>{stop();if(!document.hidden&&!isCoveredByCombat())void load();};
        document.addEventListener('visibilitychange',visibility);const unsubscribe=subscribeCombatCover(visibility);void load();
        return()=>{alive=false;stop();unsubscribe();document.removeEventListener('visibilitychange',visibility);};
    },[player,sector]);
    async function send(action: BuildingAction) {
        const previous = unconfirmed.get(account);
        if (!mounted.current || inFlight.current || live.current.player !== player) return false;
        if (previous && previous !== action) {
            setPending(previous);
            setError(retryNote);
            return false;
        }
        const owner = live.current;
        inspection.current++;
        inFlight.current = true;
        unconfirmed.set(account, action);
        setBusy(true);
        setReceipt(undefined);
        setError('');
        try {
            const result = await requestBuildings(owner.player, owner.sector, undefined, action);
            if (!mounted.current || live.current.player !== owner.player || unconfirmed.get(account) !== action) return false;
            // An inspection opened while the order was settling can finish last.
            // Its message is older than the order's confirmation or refusal.
            inspection.current++;
            if (result.ok || !result.retryable) {
                unconfirmed.delete(account);
                setPending(undefined);
            } else {
                setPending(action);
            }
            if (!result.ok) {
                setError(result.error ?? 'The counter book could not be updated.');
                return false;
            }
            if (result.character) live.current.commit(result.character, result._saveVersion);
            if (result.view) accept(result.view, owner.player);
            setReceipt(result.receipt);
            return true;
        } finally {
            inFlight.current = false;
            if (mounted.current) setBusy(false);
        }
    }
    return {
        details: entry.player === player ? entry.details : {},
        progress: entry.player === player ? entry.progress : undefined,
        work: entry.player === player ? entry.work : undefined,
        activeBuilding: entry.player === player ? entry.activeBuilding : undefined,
        error: error || (pending && !busy ? retryNote : ''), busy, receipt, pending,
        act: (action: Omit<BuildingAction, 'requestId'>) => send({ ...action, requestId: newIntentId() }),
        retry: () => pending ? send(pending) : Promise.resolve(false),
        async inspect(targetSector: number) {
            const id = ++inspection.current;
            const result = await requestBuildings(player, targetSector);
            if (!mounted.current || live.current.player !== player || id !== inspection.current) return;
            if (result.ok && result.view) accept(result.view, player);
            if (!unconfirmed.has(account)) setError(result.ok ? '' : result.error ?? 'The counter book is unavailable.');
        },
    };
}
