import { AMBIGUOUS_ACTION_MESSAGE } from "./ambiguous-action";
import {invalidateWarList, validWar} from './clan-war-list';
import {economyCharacterMatches,economyIntentSettled,pendingEconomyIntent} from './economy-request-intent';
import {clanWarViewerCache as viewerCache} from './clan-war-cache-state';
import type {ClanWarQueueActionInput,ClanShrineRoomView,CwWar,CwChallenge,WarDeclarationResult} from './clan-war-api';

export async function cwQueueAction(body:ClanWarQueueActionInput,viewer:number):Promise<{ok:boolean;error?:string;war?:CwWar;serverNow?:number;shrinePlayers?:string[];room?:ClanShrineRoomView}> {
    try {
        const response = await fetch('/api/clan/war/queue',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12_000)});
        const data=await response.json().catch(()=>({}));
        if (!response.ok) return {ok:false,error:data?.error??'The queue could not update. Try again.'};
        if (!viewerCache.current(viewer)) return {ok:false,error:'The signed-in player changed. Reopen the clan page.'};
        if (data?.ok === false || !validWar(data?.war) || data.war.id !== body.warId) {
            return {ok:false,error:AMBIGUOUS_ACTION_MESSAGE};
        }
        return {...data,ok:true,war:viewerCache.accept(data.war,viewer)};
    } catch { return {ok:false,error:'Connection lost. Your last confirmed war state is preserved. Try again.'}; }
}

// Retain the paid intent until the same declaration is authoritatively settled.
export async function cwDeclareWar(toClan:string,declarerName:string,funding:'personal'|'pool', viewer=viewerCache.scope()):Promise<WarDeclarationResult> {
    const intent = pendingEconomyIntent("clan-war-declare", [declarerName.trim().toLowerCase(), toClan.trim().toLowerCase(),...(funding==='pool'?[funding]:[])]);
    try {
        const res = await fetch("/api/clan/war/declare", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ toClan, requestId: intent.requestId,funding }),
            signal: AbortSignal.timeout(20_000),
        });
        const data = await res.json().catch(() => null) ?? {};
        // Pool payment can return an unchanged legacy save at version zero.
        const war: CwWar | undefined = data.war;
        if (res.ok && (data.ok === false || !validWar(war)
            || !war.clans.some(clan => clan.trim().toLowerCase() === toClan.trim().toLowerCase())
            || !economyCharacterMatches({name: war.declaredBy}, declarerName)
            || !economyCharacterMatches(data.character, declarerName)
            || !Number.isSafeInteger(data._saveVersion) || data._saveVersion < (funding === "pool" ? 0 : 1))) {
            return { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };
        }
        if (economyIntentSettled(res.status, data)) intent.complete();
        if (!res.ok) return { ok: false, error: data.error ?? `HTTP ${res.status}` };
        if (!viewerCache.current(viewer)) return { ok:false, error:'The signed-in player changed. Reopen the clan page.' };
        invalidateWarList(viewer);
        return { ok: true, war: viewerCache.accept(data.war, viewer)!, character: data.character, _saveVersion: data._saveVersion };
    } catch (e) { return { ok: false, error: String((e as Error).message) }; }
}

export async function cwChallengeAction(body:Record<string,unknown>,viewer=viewerCache.scope()):Promise<{ok:boolean;error?:string;war?:CwWar;challenge?:CwChallenge}> {
    try {
        const r = await fetch("/api/clan/war/challenge", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(12_000),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) return { ok: false, error: data?.error ?? `HTTP ${r.status}` };
        if (!viewerCache.current(viewer)) return { ok:false, error:'The signed-in player changed. Reopen the clan page.' };
        if (data?.ok === false || !validWar(data?.war) || data.war.id !== body.warId
            || !data.challenge?.id || (body.challengeId && data.challenge.id !== body.challengeId)) {
            return { ok:false, error: AMBIGUOUS_ACTION_MESSAGE };
        }
        invalidateWarList(viewer);
        return { ok: true, war: data.war, challenge: data.challenge };
    } catch (e) { return { ok: false, error: String((e as Error).message) }; }
}
