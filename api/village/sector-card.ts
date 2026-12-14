import { alertSectorPreparation, preparationLevels, sectorPreparationInstance } from '../_war-preparations.js';
import { isNpcAccount, npcDisplayName } from '../../shared/npc-village-roster.js';
import { withoutKvLeaseContext } from '../_kv-lock-context.js';
import { runBackgroundWork } from '../_background-work.js';
import { npcEngaged } from '../_npc-duel.js';
import { isNpcPossessed, npcPossessKey } from '../_npc-possession.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { syncCardDuelPresence } from '../card-clash/_presence.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock, LockContendedError } from '../_lock.js';
import { normalizeVillageWarRecord, villageWarKey } from '../_war-state.js';
import { sectorWarDamageMultiplier, defenderPointsMultiplier } from '../_war-structures.js';
import { sectorWarRoleOf, sectorControlSwing, ROLE_VILLAGER } from '../_war-role.js';
import { applyContestBattleByWinner, contestGarrisonReady, isSectorWarActive, lastGarrisonBattleAt, sectorWarGarrisonIdle, GARRISON_UNLOCK_IDLE_MS } from '../_sector-war.js';
import { fieldGarrisonDefender, NO_GARRISON_DEFENDER_ERROR } from '../_sector-war-garrison-defender.js';
import {
    applyPlayerAction, createAiMatch, forfeit as forfeitAiMatch, isDone as aiMatchIsDone,
    projectAiMatch, type AiMatchSession,
} from '../card-clash/_ai-engine.js';
import { commitSectorWarBattle, loadSectorWar, type SectorWarBattleCommit, type SectorWarBattleDecision } from '../_sector-war-store.js';
import { sectorWarPurseEligible, SectorWarPurseEvidenceUnavailableError } from '../_sector-war-purse-eligibility.js';
import { villageWarMapEnabled } from '../_release-flags.js';
import { resolveChronicleDeckMutation, resolveChronicleDeckWithSave, type ChronicleDeckResolution } from '../card-clash/_deck.js';
import { recordFreePlayParticipation, type FreePlayParticipation } from '../card-clash/_freeplay-legacy.js';
import {
    cardCpReply, ensureCardPvpCpCredit, prepareCardGarrisonCpCredit, settleCardCpCredit,
    type CardCpCommitted, type CardCpCredit,
} from '../card-clash/_card-cp.js';
import {
    claimOpenSectorBattle,
    endOwnOpenBattleProtection,
    gateOpenSectorBattle,
    newOpenBattleId,
    noteCalledOffOpenDuel,
    noticeOpenSectorBattle,
    OPEN_CARD_JOIN_WINDOW_MS,
    protectOpenBattleLoser,
    releaseOpenBattleFighters,
    releaseOpenBattleNotice,
} from '../_sector-contest-engage.js';
import { endOwnFieldRecoveryShield } from '../_field-recovery-shield.js';
import {
    CHRONICLE_RULES_VERSION, advanceExpiredChronicleTurn, applyAction, createMatch,
    projectMatchForViewer,
    type ChronicleActionIntent, type ChronicleMatch, type ChronicleSideKey,
} from '../../shared/chronicle-duel.js';

const SESSION_TTL_SEC=2*60*60;
/** How often a waiting attacker's own poll keeps their open table alive. The
 *  table used to be rewritten (session + presence) on EVERY 2-second poll just
 *  to refresh its TTL; once per this window keeps the same seat open. */
const AWAITING_SEAT_REFRESH_MS=10*60_000;
const ACTIONS=new Set(['normal-summon','set-monster','flip-summon','change-position','activate-magic','set-trap','activate-trap','pass-response','advance-phase','start-battle','attack','enter-main-2','enter-end-phase','end-turn','forfeit']);
/** What the finished duel did to the war, so the table can say so truthfully:
 *  a duel that ended after the war did ("past the whistle"), or that belongs to
 *  an earlier war on the sector, scores nothing and must not read as scored. */
type WarResult={scored:boolean;points?:number;reason?:string};
type Session={rulesVersion:typeof CHRONICLE_RULES_VERSION;sectorWarId:string;sector:number;attackerVillage:string;defenderVillage:string;p1Name:string;p1Deck:string[];p2Name?:string;p2Deck?:string[];state?:ChronicleMatch;status:'awaiting-defender'|'awaiting-target'|'active'|'done'|'void';createdAt:number;updatedAt:number;appliedToContest?:boolean;warResult?:WarResult;
    /** Set on an OPEN-WORLD duel (action `engage`): both seats are named, and the
     *  challenged player must take theirs by `joinBy` or it is void. */
    open?:{engageId:string;initiator:string;target:string;joinBy:number};
    /** Who played the duel out, by the free-play rules (api/card-clash/_freeplay-legacy.ts). */
    participation?:FreePlayParticipation;
    /** Chronicle Point outbox for the two duelists (api/card-clash/_card-cp.ts). */
    cpCredit?:CardCpCredit;
    /** An admin played the Cinderhold NPC's seat at some point: the duel pays nobody. */
    npcControlled?:boolean};
function warResultFrom(commit:SectorWarBattleCommit):WarResult{return commit.status==='applied'?{scored:true,points:commit.receipt.points}:{scored:false,reason:commit.status==='skipped'?commit.reason:'missing'}}
function warResultOf(session:{warResult?:WarResult}):{warResult?:WarResult}{return session.warResult?{warResult:session.warResult}:{}}
/** When the duel ended: the session's last change, stamped by the move (or the
 *  clock) that finished it. Scoring reads THIS, never the request that happens
 *  to apply it, exactly like the world-PvP continuation's `endedAt`. */
function battleEndedAt(session:{updatedAt:number}):number{return Math.floor(Number(session.updatedAt)||0)||Date.now()}
const sessionKey=(id:string)=>`sector-card:${id}`;
function ids(value:unknown):string[]{if(!Array.isArray(value))return[];return value.flatMap((entry)=>typeof entry==='string'?[entry]:entry&&typeof entry==='object'&&typeof(entry as{id?:unknown}).id==='string'?[String((entry as{id:string}).id)]:[])}
function idx(value:unknown):number|undefined{const n=Number(value);return Number.isFinite(n)?Math.floor(n):undefined}
async function villageOf(name:string){const save=await kv.get<{character?:{village?:string}}>(`save:${safeName(name)}`);return String(save?.character?.village??'').trim()}
// Deck resolution writes the player's save (starter grants + approved deck) and
// bumps `_saveVersion`. Echo the new version on every join response so the
// client's authFetch observer advances its base version; otherwise the next
// autosave echoes a stale version, 409s, and reconciles local progress away.
async function resolveDeck(name:string,requested:string[],admin:boolean):Promise<ChronicleDeckResolution|null>{return resolveChronicleDeckWithSave(name,requested,admin)}
function versionEcho(resolution:ChronicleDeckResolution):Record<string,number>{return resolution.saveVersion===undefined?{}:{_saveVersion:resolution.saveVersion}}
/** An open-world duel lives under its own id: many are fought in one war, and none is the war's table. */
const openKey=(engageId:string)=>`sector-card-open:${engageId}`;
function cleanEngageId(raw:unknown):string{const id=String(raw??'').trim();return /^[a-f0-9]{24}$/.test(id)?id:''}
function keyOf(session:Session):string{return session.open?openKey(session.open.engageId):sessionKey(session.sectorWarId)}
async function saveSession(session:Session){/* An NPC at the war table can only be an admin playing it (the server seats NPCs only in open duels): it scores, but pays no Chronicle Points. */if(!session.open&&!session.npcControlled&&(isNpcAccount(safeName(session.p1Name))||isNpcAccount(safeName(session.p2Name??''))))session.npcControlled=true;const key=keyOf(session);await kv.set(key,session,{ex:SESSION_TTL_SEC});await syncCardDuelPresence(kv,key,session,SESSION_TTL_SEC)}
async function applyOutcome(session:Session){if(!session.state?.winner||session.appliedToContest)return;const winner=session.state.winner;const winnerName=winner==='p1'?session.p1Name:winner==='p2'?(session.p2Name??''):'';const loserName=winner==='p1'?(session.p2Name??''):winner==='p2'?session.p1Name:'';const[winnerRole,loserRole]=await Promise.all([sectorWarRoleOf(winnerName),sectorWarRoleOf(loserName)]);const endedAt=battleEndedAt(session);/* One CAS commits the receipt with the tally (deduped past the in-row ledger). A settled war is no longer written, a duel opened before this contest instance belongs to an earlier war on the sector, and a duel that ENDED after the war stopped being live is past the whistle: it is skipped, never scored as a 0-point receipt (which still logged `battle-scored` and still put its winner on the capture credit). */const commit=await commitSectorWarBattle({contestId:session.sectorWarId,battleId:session.open?`card-open:${session.sectorWarId}:${session.open.engageId}`:`card:${session.sectorWarId}:${session.createdAt}`,decide:async(contest):Promise<SectorWarBattleDecision>=>{if(contest.flipped||contest.expiredAt)return{kind:'skip',reason:'terminal'};if(session.createdAt<contest.startedAt)return{kind:'skip',reason:'superseded'};if(!isSectorWarActive(contest,endedAt))return{kind:'skip',reason:'superseded'};const[atkRaw,defRaw]=await Promise.all([kv.get<Record<string,unknown>>(villageWarKey(session.attackerVillage)),kv.get<Record<string,unknown>>(villageWarKey(session.defenderVillage))]);const outcome=applyContestBattleByWinner(contest,winner,{now:endedAt,roleSwing:sectorControlSwing(winnerRole,loserRole),attackerMult:sectorWarDamageMultiplier(normalizeVillageWarRecord(session.attackerVillage,atkRaw??undefined)),defenderMult:defenderPointsMultiplier(normalizeVillageWarRecord(session.defenderVillage,defRaw??undefined)),by:winnerName});if(!outcome)return{kind:'skip',reason:'draw'};/* sectors never flip mid-war — settlement compares the tallies at 72h */return{kind:'score',outcome,attackerWon:winner==='p1',by:winnerName,at:endedAt,purseEligible:await sectorWarPurseEligible({winnerName,loserName,endedAt})}}});session.appliedToContest=true;session.warResult=warResultFrom(commit)}
async function persist(session:Session):Promise<CardCpCommitted>{if(session.status==='done'){const first=!session.appliedToContest;await applyOutcome(session);if(first&&session.open)await protectOpenDuelLoser(session)}await saveSession(session);return settlePoints(session)}
/** One duel per table row (a finished table is replaced by a new row) and per open duel. */
function pointsReceiptId(session:Session):string{return session.open?`card-pvp:sector-open:${session.open.engageId}`:`card-pvp:sector:${session.sectorWarId}:${session.createdAt}`}
/** Pay (or retry) a finished player duel's Chronicle Points, whatever the war made of it. Idempotent. */
async function settlePoints(session:Session):Promise<CardCpCommitted>{if(session.status!=='done')return{};const prepared=ensureCardPvpCpCredit(session,pointsReceiptId(session),'war');const points=await settleCardCpCredit(session.cpCredit);if(prepared||points.changed)await kv.set(keyOf(session),session,{ex:SESSION_TTL_SEC});return points.committed}
/** The viewer's Chronicle Point result, and their fresh save once after it committed. */
async function pointsReply(session:Session,viewer:string,admin:boolean,committed?:CardCpCommitted):Promise<Record<string,unknown>>{if(session.status!=='done')return{};const reply=await cardCpReply(session.cpCredit,viewer,{committed,deliver:!admin});if(reply.changed)await kv.set(keyOf(session),session,{ex:SESSION_TTL_SEC});return reply.body}
/** An open duel was decided: its loser is protected. The winner, and either side of a draw, may fight again at once (owner ruling 2026-10-09). */
async function protectOpenDuelLoser(session:Session){const winner=session.state?.winner;const loser=winner==='p1'?(session.p2Name??''):winner==='p2'?session.p1Name:'';if(loser)await protectOpenBattleLoser(session.sectorWarId,loser,Date.now())}
// The shared clock: passes expired turns, and forfeits a duelist who misses two in
// a row (shared/chronicle-duel.ts advanceExpiredChronicleTurn); applyOutcome then
// scores that forfeit on the contest like any other result. Returns whether the
// clock settled anything, so the handler can keep it even when it refuses the request.
//
// `catchUp`: only a duelist's request stores the clock here, so a duel both
// duelists walked out of needed one stored request per missed turn and never
// ended; the sector's only table stayed locked for the row's two hours. Every
// turn already due is now passed at once, at its own deadline.
function timeout(session:Session,now:number):boolean{if(!session.state||session.state.status!=='active')return false;const state=advanceExpiredChronicleTurn(session.state,now,{catchUp:true});const advanced=state!==session.state;if(!advanced)return false;session.state=state;session.status=state.status==='complete'?'done':'active';session.updatedAt=now;/* A clock ending is not a played duel: it earns no Chronicle Points. */if(session.status==='done'&&session.participation)session.participation.endedBy='timeout';return true}
/** Count one applied move toward the duel's participation record. */
function noteMove(session:Session,side:ChronicleSideKey,action:string,now:number){session.participation=recordFreePlayParticipation(session.participation??{startedAt:now,p1Actions:0,p2Actions:0},side,action,session.status==='done')}
function intent(body:Record<string,unknown>,action:string):ChronicleActionIntent{return{action,handIndex:idx(body.handIndex),zoneIndex:idx(body.zoneIndex),tributeZoneIndexes:Array.isArray(body.tributeZoneIndexes)?body.tributeZoneIndexes.map(idx).filter((n):n is number=>n!==undefined):undefined,attackerZoneIndex:idx(body.attackerZoneIndex),targetZoneIndex:body.targetZoneIndex===null?null:idx(body.targetZoneIndex),targetSide:body.targetSide==='p1'||body.targetSide==='p2'?body.targetSide:undefined,graveyardIndex:idx(body.graveyardIndex),...(body.position==='attack'||body.position==='defense'?{position:body.position}:{})}}


// --- Garrison: the sector's own defence stands in for an absent player ------
//
// A Card contest scores nothing until a defender takes the other seat, so a
// village that simply never logs in used to run the 72h clock out at 0-0 and
// keep the sector on settlement's tie-to-the-defender rule. After
// GARRISON_UNLOCK_IDLE_MS with no LIVE battle the attacker may instead play the
// defending village's SEALED deck, driven by the server-owned Chronicle AI
// (api/card-clash/_ai-engine.ts) in `external` settlement mode -- this endpoint
// settles the contest, and the AI path pays no reward of its own.
//
// The AI plays at GARRISON_AI_DIFFICULTY over the defence's REAL deck. The
// balance lever here is deliberately the payout, not a deliberately weak
// opponent: applySectorWarBattle already halves a garrison win and caps the
// war-wide total, so a garrison that folded on sight would just be a different
// free-points hole. One constant, easy to turn down.
const GARRISON_AI_DIFFICULTY = 'hard' as const;
const garrisonKey = (id: string) => `sector-card-garrison:${id}`;

type GarrisonSession = {
    // `p1Name` and `status` exist so this row satisfies CardDuelSessionShape
    // (api/card-clash/_presence.ts) and the heartbeat resolver can read it. The
    // garrison is an AI, so there is no p2 to enrol -- cardDuelParticipants drops
    // the empty seat and the lone attacker is the duelist.
    p1Name: string;
    status: 'active' | 'done';
    sectorWarId: string;
    sector: number;
    attackerVillage: string;
    defenderVillage: string;
    attackerName: string;
    /** safeName of the player whose sealed deck the garrison is playing. */
    defenderSlug: string;
    defendedByKage: boolean;
    match: AiMatchSession;
    createdAt: number;
    updatedAt: number;
    appliedToContest?: boolean;
    warResult?: WarResult;
    /** Chronicle Point outbox for a won assault (api/card-clash/_card-cp.ts). */
    cpCredit?: CardCpCredit;
};

/** Pay (or retry) a won assault's Chronicle Points: the garrison's two-hour
 *  re-form window is what bounds it. A loss, draw or forfeit pays nothing. */
async function settleGarrisonPoints(session: GarrisonSession): Promise<{ changed: boolean; committed: CardCpCommitted }> {
    if (!aiMatchIsDone(session.match)) return { changed: false, committed: {} };
    let prepared = false;
    if (!session.cpCredit) {
        const credit = prepareCardGarrisonCpCredit({
            receiptId: `card-pve:${session.match.matchId}`,
            attackerName: session.attackerName,
            won: session.match.winner === 'player',
            endedAt: battleEndedAt(session),
        });
        if (credit) {
            session.cpCredit = credit;
            prepared = true;
        }
    }
    const points = await settleCardCpCredit(session.cpCredit);
    return { changed: prepared || points.changed, committed: points.committed };
}

/** The attacker's Chronicle Point result, and their fresh save once after it committed. */
async function garrisonPointsReply(session: GarrisonSession, admin: boolean, committed?: CardCpCommitted): Promise<Record<string, unknown>> {
    const reply = await cardCpReply(session.cpCredit, session.attackerName, { committed, deliver: !admin });
    if (reply.changed) await kv.set(garrisonKey(session.sectorWarId), session, { ex: SESSION_TTL_SEC });
    return reply.body;
}

/** Read a player's server-approved Chronicle deck WITHOUT writing their save.
 *  resolveChronicleDeckWithSave grants starter cards and bumps `_saveVersion`;
 *  running that on the DEFENDER as a side effect of someone else's assault
 *  would mutate an uninvolved player's save, so the garrison uses the pure half
 *  and simply refuses a defender who has no legal deck of their own yet. */
async function sealedGarrisonDeck(slug: string): Promise<string[] | null> {
    const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${safeName(slug)}`);
    const character = save?.character;
    if (!character) return null;
    const resolved = resolveChronicleDeckMutation(character, []);
    return resolved.ok ? resolved.value.deck : null;
}

/** Apply a finished garrison match to the contest at garrison weight. Idempotent
 *  through the contest's own battle receipt, under the contest lock. */
async function applyGarrisonOutcome(session: GarrisonSession): Promise<void> {
    if (session.appliedToContest) return;
    const result = session.match.winner;
    if (!result) return;
    const winner: 'p1' | 'p2' | 'draw' = result === 'player' ? 'p1' : result === 'opponent' ? 'p2' : 'draw';
    const attackerWon = winner === 'p1';
    // The garrison is an AI holding ground, not the Anbu whose deck it borrowed:
    // it weighs as a plain villager and credits nobody. Mirrors the Combat
    // garrison in api/village/sector-war.ts.
    const winnerName = attackerWon ? session.attackerName : '';
    const attackerRole = await sectorWarRoleOf(session.attackerName);
    const [winnerRole, loserRole] = attackerWon
        ? [attackerRole, ROLE_VILLAGER] as const
        : [ROLE_VILLAGER, attackerRole] as const;
    const endedAt = battleEndedAt(session);
    const commit = await commitSectorWarBattle({
        contestId: session.sectorWarId,
        battleId: `card-garrison:${session.sectorWarId}:${session.createdAt}`,
        decide: async (contest): Promise<SectorWarBattleDecision> => {
            // A settled war's row is no longer written; an assault opened
            // against an earlier war on this sector never scores this one; and
            // one that ended after the war stopped being live is past the
            // whistle — skipped, never a 0-point receipt.
            if (contest.flipped || contest.expiredAt) return { kind: 'skip', reason: 'terminal' };
            if (session.createdAt < contest.startedAt) return { kind: 'skip', reason: 'superseded' };
            if (!isSectorWarActive(contest, endedAt)) return { kind: 'skip', reason: 'superseded' };
            const at = endedAt;
            const [atkRaw, defRaw] = await Promise.all([
                kv.get<Record<string, unknown>>(villageWarKey(session.attackerVillage)),
                kv.get<Record<string, unknown>>(villageWarKey(session.defenderVillage)),
            ]);
            const outcome = applyContestBattleByWinner(contest, winner, {
                now: at,
                roleSwing: sectorControlSwing(winnerRole, loserRole),
                attackerMult: sectorWarDamageMultiplier(normalizeVillageWarRecord(session.attackerVillage, atkRaw ?? undefined)),
                defenderMult: defenderPointsMultiplier(normalizeVillageWarRecord(session.defenderVillage, defRaw ?? undefined)),
                by: winnerName,
                // Half-weight + war cap on an attacker win; merc-repel weight when
                // the garrison holds. Exactly Combat's split.
                garrisonBattle: attackerWon,
                supportMultiplier: 1 + preparationLevels(normalizeVillageWarRecord(session.attackerVillage, atkRaw ?? undefined), sectorPreparationInstance(contest), endedAt).warAcademy / 10,
                mercBattle: !attackerWon,
            });
            if (!outcome) return { kind: 'skip', reason: 'draw' }; // draw -- nothing scores
            return {
                kind: 'score', outcome, attackerWon, by: winnerName, at,
                // Flagged on EITHER outcome: the re-form window keys on it, and a
                // loss must start that cooldown too. garrisonPointsInWar filters on
                // attackerWon, so a hold never eats the attacker's cap.
                garrison: true,
            };
        },
    });
    session.appliedToContest = true;
    session.warResult = warResultFrom(commit);
}

/** Persist the garrison row AND its battle presence together.
 *
 *  A garrison assault is a real multi-turn Chronicle match, so it makes the
 *  attacker provably in a fight exactly like a live duel does (c998682d3) and
 *  like the Combat garrison already does through its Solo-PvE session. Without
 *  this the attacker could be roamed and attacked mid-match -- the same gap the
 *  presence pass closed everywhere else. `status` mirrors the match so the row
 *  retires its own projection the moment the assault finishes. */
async function saveGarrison(session: GarrisonSession): Promise<void> {
    session.status = session.match.status === 'done' ? 'done' : 'active';
    const key = garrisonKey(session.sectorWarId);
    await kv.set(key, session, { ex: SESSION_TTL_SEC });
    await syncCardDuelPresence(kv, key, session, SESSION_TTL_SEC);
}

type GarrisonReply = { status: 200 | 400 | 403 | 404 | 409; body: Record<string, unknown> };

/** Act on the attacker's OWN live garrison match. No contest gate: a match in
 *  progress always finishes (the war ending mid-match only means the result
 *  will not score — applyGarrisonOutcome reads the battle's own clock). */
async function actOnOwnGarrison(session: GarrisonSession, action: string, body: Record<string, unknown>, now: number, admin: boolean): Promise<GarrisonReply> {
    if (action === 'join' || action === 'state') {
        return { status: 200, body: { session: projectAiMatch(session.match), garrisonDefendedByKage: session.defendedByKage } };
    }
    if (!ACTIONS.has(action)) return { status: 400, body: { error: `Unknown action: ${action}` } };
    if (action === 'forfeit') {
        forfeitAiMatch(session.match);
    } else {
        const applied = applyPlayerAction(session.match, intent(body, action), now);
        if (!applied.ok) return { status: 400, body: { error: applied.error } };
    }
    session.updatedAt = now;
    if (aiMatchIsDone(session.match)) await applyGarrisonOutcome(session);
    const points = await settleGarrisonPoints(session);
    await saveGarrison(session);
    const pointsBody = await garrisonPointsReply(session, admin, points.committed);
    return { status: 200, body: { ...pointsBody, session: projectAiMatch(session.match), ...warResultOf(session) } };
}

async function runGarrison(me: string, admin: boolean, sectorWarId: string, action: string, body: Record<string, unknown>): Promise<GarrisonReply> {
    const now = Date.now();
    let session = await kv.get<GarrisonSession>(garrisonKey(sectorWarId));
    const previous = session;
    const mine = !!session && session.match.rulesVersion === CHRONICLE_RULES_VERSION && safeName(session.attackerName) === safeName(me);
    if (session && mine && session.match.status === 'active') return actOnOwnGarrison(session, action, body, now, admin);
    if (session && mine && action === 'state') {
        // A finished assault's poll retries its Chronicle Points if they are still owed.
        const points = await settleGarrisonPoints(session);
        if (points.changed) await kv.set(garrisonKey(sectorWarId), session, { ex: SESSION_TTL_SEC });
        const pointsBody = await garrisonPointsReply(session, admin, points.committed);
        return { status: 200, body: { ...pointsBody, session: projectAiMatch(session.match), ...warResultOf(session) } };
    }

    // Everything else opens (or would open) a NEW match, and that needs a live
    // Card war this player attacks. A war that has ended — captured, defended,
    // abandoned or past its 72 hours — mints nothing, and says so: the idle
    // check below would otherwise blame a defender who is not there.
    const contest = await loadSectorWar(sectorWarId);
    if (!contest || !isSectorWarActive(contest, now)) return { status: 409, body: { error: 'No active sector war for that id.' } };
    if (contest.winCondition !== 'card') return { status: 409, body: { error: 'That sector is not a Card contest.' } };
    const myVillage = admin ? contest.attackerVillage : await villageOf(me);
    if (myVillage !== contest.attackerVillage) {
        return { status: 403, body: { error: 'Only the attacking village can fight the garrison.' } };
    }

    if (session && !mine) {
        // A retired-rules match, or one another attacker from this village left
        // behind, is not resumable. Only a finished one may be replaced.
        if (session.match.status === 'active') {
            return { status: 409, body: { error: 'Another assault on this garrison is still in progress.' } };
        }
        session = null;
    }

    // Nothing live of this attacker's is left to act on: only `join` may open
    // a match, and a `state` with no match of theirs finds none.
    if (action === 'state') return { status: 404, body: { error: 'No garrison assault in progress.' } };
    if (action !== 'join') return { status: 409, body: { error: 'Open the garrison assault before acting on it.' } };

    // The unlock is re-checked HERE, at the only point that mints a match --
    // never trusted from the client, and never from a stale read: a defender
    // who fought two minutes ago has already re-locked this.
    if (!contestGarrisonReady(contest, now)) {
        if (contest.infiltration && contest.infiltration.until <= now) return { status: 409, body: { error: 'Complete the stronghold infiltration orders to draw out the Anbu.' } };
        // Two different reasons, two different messages -- "a defender is
        // actually here" and "you just fought the garrison" are not the same
        // news, and telling a player the wrong one is worse than saying nothing.
        const inMin = (from: number) => Math.max(1, Math.ceil((GARRISON_UNLOCK_IDLE_MS - (now - from)) / 60_000));
        const error = sectorWarGarrisonIdle(contest, now)
            ? `The garrison is still re-forming - you can fight it again in ${inMin(lastGarrisonBattleAt(contest))} min.`
            : `The defence is still contesting this sector - the garrison can be fought in ${inMin(Math.max(contest.lastLiveBattleAt ?? 0, contest.startedAt))} min if no defender answers.`;
        return { status: 409, body: { error } };
    }
    // The first Anbu in rotation (then the Kage) who actually HAS a legal deck
    // holds the garrison: one appointee without a deck no longer refuses the
    // assault while the rest of the village could have held it.
    const fielded = await fieldGarrisonDefender(contest.defenderVillage, sealedGarrisonDeck);
    if (!fielded.ok) {
        return { status: 409, body: { error: fielded.reason === 'no-defender'
            ? NO_GARRISON_DEFENDER_ERROR
            : 'The garrison has no legal deck to hold this sector with.' } };
    }
    const defender = fielded.defender;
    const garrisonDeck = fielded.fielded;
    const attackerDeck = await resolveDeck(me, ids(body.deck ?? body.defaultDeck), admin);
    if (!attackerDeck) return { status: 400, body: { error: 'No legal 40-card Chronicle deck is available.' } };

    const match = createAiMatch(
        `sector-card-garrison:${sectorWarId}:${now}`, me, attackerDeck.deck, GARRISON_AI_DIFFICULTY, now, Math.random,
        'external', undefined,
        { name: `${contest.defenderVillage} Garrison`, deck: garrisonDeck, deckName: `${contest.defenderVillage} Garrison` },
    );
    const fresh: GarrisonSession = {
        p1Name: me, status: 'active',
        sectorWarId, sector: contest.sector,
        attackerVillage: contest.attackerVillage, defenderVillage: contest.defenderVillage,
        attackerName: me, defenderSlug: defender.slug, defendedByKage: defender.byKage,
        match, createdAt: now, updatedAt: now,
    };
    if (aiMatchIsDone(fresh.match)) await applyGarrisonOutcome(fresh);
    // The new row replaces the finished one's outbox: pay what it still owes first.
    if (previous && aiMatchIsDone(previous.match)) await settleGarrisonPoints(previous);
    await saveGarrison(fresh);
    await alertSectorPreparation(contest, `card-garrison:${now}`, 'card', now).catch(() => undefined);
    return { status: 200, body: { ...versionEcho(attackerDeck), session: projectAiMatch(fresh.match), garrisonDefendedByKage: defender.byKage, ...warResultOf(fresh) } };
}

type TableReply = { status: 200 | 400 | 403 | 404 | 409; body: Record<string, unknown> };

/** A table answer that is not a match yet: the client shows its waiting panel.
 *  `awaiting-attacker` = nobody has opened the table; `awaiting-defender` =
 *  an attacker has, and the defender's seat is open. */
function waitingTable(status: 'awaiting-attacker' | 'awaiting-defender', viewerSide: ChronicleSideKey | null): Record<string, unknown> {
    return { rulesVersion: CHRONICLE_RULES_VERSION, status, viewerSide };
}

function seatedProjection(session: Session, side: ChronicleSideKey): Record<string, unknown> {
    return session.state
        ? projectMatchForViewer(session.state, side) as unknown as Record<string, unknown>
        : { rulesVersion: CHRONICLE_RULES_VERSION, status: session.status, viewerSide: side };
}

/**
 * A `state` poll from someone with no seat at this table. Duelists only see the
 * match — but a DEFENDER of this war who opened the table before any attacker
 * did must still be seated the moment one does. Their screen used to call
 * `join` once, be told "waiting for an attacker", and then poll a `state` that
 * answered 403 forever. They now get a waiting answer, and `seatOpen` once
 * there is a seat for them to take with a `join`. Never the match itself.
 */
/*
 * A waiting attacker's own `state` poll refreshes the table every
 * AWAITING_SEAT_REFRESH_MS. One left unrefreshed past this was walked away
 * from: it used to block every other attacker of that village for the row's
 * full two hours, and a defender who arrived was seated against the empty
 * chair and handed the war a clock-forfeit "win".
 */
const STALE_AWAITING_MS = AWAITING_SEAT_REFRESH_MS + 5 * 60_000;
function abandonedWait(session: Session | null, now: number): boolean {
    return !!session && session.status === 'awaiting-defender' && now - session.updatedAt >= STALE_AWAITING_MS;
}
/** No live or waiting duel holds this table, so an attacker may open a new one. */
function tableFree(session: Session | null, now: number): boolean {
    return !session || session.status === 'done' || session.status === 'void' || abandonedWait(session, now);
}

async function unseatedState(session: Session | null, sectorWarId: string, me: string, now: number): Promise<TableReply> {
    const village = await villageOf(me);
    if (!session) {
        const contest = await loadSectorWar(sectorWarId);
        if (contest && contest.winCondition === 'card' && isSectorWarActive(contest, now) && village === contest.defenderVillage) {
            return { status: 200, body: { session: waitingTable('awaiting-attacker', null) } };
        }
        return { status: 404, body: { error: 'No card duel session yet.' } };
    }
    if (village === session.defenderVillage) {
        if (tableFree(session, now)) return { status: 200, body: { session: waitingTable('awaiting-attacker', null) } };
        if (session.status === 'awaiting-defender') return { status: 200, body: { session: waitingTable('awaiting-defender', null), seatOpen: true } };
        return { status: 409, body: { error: 'The defender seat is unavailable.' } };
    }
    return { status: 403, body: { error: 'Only duelists may inspect this battle.' } };
}

async function runTable(me: string, admin: boolean, sectorWarId: string, action: string, body: Record<string, unknown>): Promise<TableReply> {
    let session = await kv.get<Session>(sessionKey(sectorWarId));
    const now = Date.now();
    if (session && session.rulesVersion !== CHRONICLE_RULES_VERSION) return { status: 409, body: { error: 'This duel used retired rules; start a new duel.' } };
    const advanced = session ? timeout(session, now) : false;
    const viewer: ChronicleSideKey | null = session
        ? safeName(session.p1Name) === safeName(me) ? 'p1' : session.p2Name && safeName(session.p2Name) === safeName(me) ? 'p2' : null
        : null;
    /* A duelist's (or an admin's) request scores and stores what the clock settled before it is judged, so a refused move cannot drop it. Nobody else moves a duel's clock; a join that replaces a finished table scores it first (below), and timeout() catches up every turn already due, so a duel both duelists walked out of reads as finished to the next attacker. A state poll persists it itself. */
    if (session && advanced && action !== 'state' && (viewer || admin)) await persist(session);

    // The attacker who opened a waiting table can call it off; leaving the
    // waiting screen does. A void table is free for the next attacker.
    if (action === 'cancel') {
        if (session && viewer === 'p1' && session.status === 'awaiting-defender') {
            session.status = 'void';
            session.updatedAt = now;
            await saveSession(session);
        }
        return { status: 200, body: { session: waitingTable('awaiting-attacker', null) } };
    }

    if (action === 'state') {
        if (!viewer && !admin) return unseatedState(session, sectorWarId, me, now);
        if (!session) return { status: 404, body: { error: 'No card duel session yet.' } };
        // Write only what changed. Every duelist polls every two seconds, and
        // each poll used to rewrite the session and both presence rows under
        // the table lock even when nothing had moved.
        let committed: CardCpCommitted = {};
        if (advanced || (session.status === 'done' && !session.appliedToContest)) {
            committed = await persist(session);
        } else if (session.status === 'done') {
            committed = await settlePoints(session);
        } else if (viewer === 'p1' && session.status === 'awaiting-defender' && now - session.updatedAt >= AWAITING_SEAT_REFRESH_MS) {
            // A waiting attacker's open table stays alive while they wait.
            session.updatedAt = now;
            await saveSession(session);
        }
        const points = await pointsReply(session, me, admin, committed);
        return { status: 200, body: { ...points, session: seatedProjection(session, viewer ?? 'p1'), ...warResultOf(session) } };
    }

    if (action === 'join' || action === 'submit-deck') {
        // A duelist already seated at a live table re-enters it (a refresh):
        // no deck work and no contest gate — a match in progress always
        // finishes, and its result scores by the duel's own clock.
        if (session && session.status !== 'done' && session.status !== 'void' && viewer) {
            return { status: 200, body: { session: seatedProjection(session, viewer) } };
        }
        // The server plays an NPC's seat only in open duels (api/_npc-card-duel-driver.ts),
        // so at the table an NPC sits only under an admin's control (owner
        // ruling 2026-11-09: an admin-played NPC fights, and scores, for real).
        if (isNpcAccount(me) && !admin && !(await isNpcPossessed(me))) return { status: 403, body: { error: 'Cinderhold shinobi answer war duels in the field.' } };
        const contest = await loadSectorWar(sectorWarId);
        // An ENDED war opens and answers no tables. A defended or abandoned
        // row lingers for a day after its verdict; a table on it used to play
        // a whole duel the war could no longer count.
        if (!contest || !isSectorWarActive(contest, now) || contest.winCondition !== 'card') {
            return { status: 409, body: { error: 'No active Card contest for that sector.' } };
        }
        const myVillage = admin ? (body.side === 'p2' ? contest.defenderVillage : contest.attackerVillage) : await villageOf(me);
        const attacker = myVillage === contest.attackerVillage;
        const defender = myVillage === contest.defenderVillage;
        if (!attacker && !defender) return { status: 403, body: { error: 'You are not a participant in this sector war.' } };
        if (!session || tableFree(session, now)) {
            // A defender who arrives before any attacker waits for one: a
            // waiting answer their screen polls through, not an error.
            if (!attacker) return { status: 200, body: { session: waitingTable('awaiting-attacker', null) } };
            const resolution = await resolveDeck(me, ids(body.deck ?? body.defaultDeck), admin);
            if (!resolution) return { status: 400, body: { error: 'No legal 40-card Chronicle deck is available.' } };
            /* A finished table is scored before a new one replaces it, including one the clock ended on this request (applyOutcome runs once per table). Its Chronicle Points are settled first too: the new row replaces its outbox. */
            if (session) { await applyOutcome(session); await settlePoints(session); }
            session = {
                rulesVersion: CHRONICLE_RULES_VERSION, sectorWarId, sector: contest.sector,
                attackerVillage: contest.attackerVillage, defenderVillage: contest.defenderVillage,
                p1Name: me, p1Deck: resolution.deck, status: 'awaiting-defender', createdAt: now, updatedAt: now,
            };
            await saveSession(session);
            await alertSectorPreparation(contest, `card-table:${now}`, 'card', now).catch(() => undefined);
            return { status: 200, body: { ...versionEcho(resolution), session: waitingTable('awaiting-defender', 'p1') } };
        }
        if (session.status !== 'awaiting-defender') return { status: 409, body: { error: 'The defender seat is unavailable.' } };
        if (!defender) return { status: 409, body: { error: 'Another challenger from your village already holds this table. Wait for its duel to finish.' } };
        const resolution = await resolveDeck(me, ids(body.deck ?? body.defaultDeck), admin);
        if (!resolution) return { status: 400, body: { error: 'No legal 40-card Chronicle deck is available.' } };
        session.p2Name = me;
        session.p2Deck = resolution.deck;
        session.state = createMatch(session.p1Name, session.p1Deck, me, resolution.deck, Math.random, now);
        session.status = 'active';
        session.participation = { startedAt: now, p1Actions: 0, p2Actions: 0 };
        session.updatedAt = now;
        await saveSession(session);
        return { status: 200, body: { ...versionEcho(resolution), session: projectMatchForViewer(session.state, 'p2') } };
    }

    if (!session || !session.state) return { status: 404, body: { error: 'No active card battle.' } };
    const side = viewer ?? (admin ? (body.side === 'p2' ? 'p2' : 'p1') : null);
    if (!side) return { status: 403, body: { error: 'Only the two duelists can act.' } };
    if (!ACTIONS.has(action)) return { status: 400, body: { error: `Unknown action: ${action}` } };
    const requested = intent(body, action);
    const applied = applyAction(session.state, side, requested, now);
    if (!applied.ok) return { status: 400, body: { error: applied.error } };
    session.state = applied.state;
    session.status = applied.state.status === 'complete' ? 'done' : 'active';
    session.updatedAt = now;
    noteMove(session, side, requested.action, now);
    const committed = await persist(session);
    const points = await pointsReply(session, me, admin, committed);
    return { status: 200, body: { ...points, session: projectMatchForViewer(session.state, side), ...warResultOf(session) } };
}

/** An open duel that is not a match yet, as one duelist sees it: whom it is
 *  waiting on, or that it went void. */
function openWaiting(session: Session, side: ChronicleSideKey): Record<string, unknown> {
    return {
        rulesVersion: CHRONICLE_RULES_VERSION,
        status: session.status,
        viewerSide: side,
        opponent: side === 'p1' ? session.p2Name : session.p1Name,
        ...(session.open ? { initiator: session.open.initiator } : {}),
    };
}

/**
 * An OPEN-WORLD card duel against an enemy standing in this sector (owner
 * ruling 2026-10-08; api/_sector-contest-engage.ts). The same gates as a Combat
 * attack, then a duel with BOTH seats named, under its own id. The challenged
 * player's client opens it on its own the moment it hears, and their join deals
 * the match. One who never takes their seat within OPEN_CARD_JOIN_WINDOW_MS
 * leaves it void: nothing scores, as an unanswered Combat attack scores nothing.
 */
async function runEngage(me: string, sectorWarId: string, body: Record<string, unknown>): Promise<TableReply> {
    const now = Date.now();
    const gate = await gateOpenSectorBattle({ me, target: body.target, sectorWarId, kind: 'card', now });
    if (!gate.ok) return { status: gate.status, body: { error: gate.error, ...(gate.retryAfterMs ? { retryAfterMs: gate.retryAfterMs } : {}) } };
    const resolution = await resolveDeck(me, ids(body.deck ?? body.defaultDeck), false);
    if (!resolution) return { status: 400, body: { error: 'No legal 40-card Chronicle deck is available.' } };
    const claim = await claimOpenSectorBattle({ contestId: sectorWarId, kind: 'card', me, target: gate.target, now });
    if (!claim.ok) return { status: claim.status, body: { error: claim.error, retryAfterMs: claim.retryAfterMs } };
    const engageId = newOpenBattleId();
    // Seat p1 is the attacking village's fighter, whoever started it.
    const mySide: ChronicleSideKey = gate.p1 === me ? 'p1' : 'p2';
    const session: Session = {
        rulesVersion: CHRONICLE_RULES_VERSION, sectorWarId, sector: gate.contest.sector,
        attackerVillage: gate.contest.attackerVillage, defenderVillage: gate.contest.defenderVillage,
        p1Name: gate.p1, p2Name: gate.p2,
        p1Deck: mySide === 'p1' ? resolution.deck : [],
        ...(mySide === 'p2' ? { p2Deck: resolution.deck } : {}),
        status: 'awaiting-target',
        open: { engageId, initiator: me, target: gate.target, joinBy: now + OPEN_CARD_JOIN_WINDOW_MS },
        createdAt: now, updatedAt: now,
    };
    // A Cinderhold NPC answers in person: the server takes its seat
    // (api/_npc-card-duel-driver.ts). Under admin control the admin plays it:
    // the duel scores for the war like any other (owner ruling 2026-11-09), but
    // pays no Chronicle Points. An admin-controlled NPC may also start one.
    const npcTarget = isNpcAccount(gate.target);
    const npc = npcTarget ? gate.target : isNpcAccount(me) ? me : '';
    try {
        if (npc) {
            // Under the NPC's possession lock (the one an admin takeover holds),
            // read its control and register the seat before the duel exists, so
            // a takeover can never slip in between (api/admin/npc-possess.ts),
            // and the server takes the seat back if the admin lets go mid-duel.
            const driver = await import('../_npc-card-duel-driver.js');
            const refusal = await withKvLock(npcPossessKey(npc), async () => {
                if (process.env.DISABLE_NPC_VILLAGE === '1') return { status: 409 as const, error: 'Cinderhold shinobi cannot fight on this server right now.' };
                // One fight at a time, as for a player: not while it is in a
                // shinobi duel or another war duel the server is playing.
                if (await npcEngaged(npc, now)) return { status: 409 as const, error: `${npcDisplayName(npc)} is already in a fight.` };
                if (await isNpcPossessed(npc)) session.npcControlled = true;
                // Registered whatever its seat, so every busy check sees it. The
                // server can only PLAY the defending seat (Cinderhold declares no
                // wars yet); on the attacking side it only runs the clock.
                await driver.registerNpcCardDuel(engageId, { npc, sectorWarId, at: now });
                return null;
            }, { failClosed: true });
            if (refusal) {
                await claim.release();
                return { status: refusal.status, body: { error: refusal.error } };
            }
        }
        await saveSession(session);
    } catch (err) {
        await claim.release();
        throw err;
    }
    // Starting it ends the challenger's own post-defeat shields, as a Combat
    // raid does: the target could not start one back while they lasted.
    endOwnFieldRecoveryShield(me);
    await endOwnOpenBattleProtection(sectorWarId, me);
    await noticeOpenSectorBattle({ kind: 'card', from: me, fromCharacter: gate.myCharacter, to: gate.target, sectorWarId, engageId, now });
    if (npcTarget) {
        void import('../_npc-card-duel-driver.js').then((driver) => driver.kickNpcCardDuel(engageId))
            .catch((error) => console.error('[village/sector-card] npc duel driver', String(error)));
    }
    return { status: 200, body: { ...versionEcho(resolution), engageId, session: openWaiting(session, mySide) } };
}

/** Act on an open-world duel: only its two named duelists (and admins) may. */
async function runOpenDuel(me: string, admin: boolean, sectorWarId: string, engageId: string, action: string, body: Record<string, unknown>): Promise<TableReply> {
    const session = await kv.get<Session>(openKey(engageId));
    const now = Date.now();
    if (!session || !session.open || session.sectorWarId !== sectorWarId) return { status: 404, body: { error: 'That battle is no longer open.' } };
    if (session.rulesVersion !== CHRONICLE_RULES_VERSION) return { status: 409, body: { error: 'This duel used retired rules; start a new duel.' } };
    const named: ChronicleSideKey | null = safeName(session.p1Name) === safeName(me) ? 'p1'
        : session.p2Name && safeName(session.p2Name) === safeName(me) ? 'p2' : null;
    const seat = named ?? (admin ? (body.side === 'p2' ? 'p2' : 'p1') : null);
    if (!seat) return { status: 403, body: { error: 'Only the two duelists can see this battle.' } };
    // A Cinderhold NPC's seat played by an admin (its control token, or the
    // admin password): the duel still scores for the war, but pays no
    // Chronicle Points (owner rulings 2026-11-09).
    const seatName = safeName(String(seat === 'p1' ? session.p1Name : session.p2Name ?? ''));
    if (!session.npcControlled && isNpcAccount(seatName) && action !== 'state'
        && (admin || (named && await isNpcPossessed(me)))) session.npcControlled = true;

    if (session.status === 'awaiting-target') {
        const expired = now > session.open.joinBy;
        // The challenger may call it off before it starts. Leaving the waiting
        // screen does, so a target who arrives late never deals a match its
        // challenger has already walked away from (and would forfeit by clock).
        const cancelled = action === 'cancel' && safeName(session.open.initiator) === safeName(me);
        if (expired || cancelled) {
            session.status = 'void';
            session.updatedAt = now;
            await saveSession(session);
            // Inside the window both holds are this duel's, so calling it off
            // frees both duelists at once. Past it they have lapsed, and either
            // may already hold one for another duel, which must not be freed.
            if (!expired) {
                await releaseOpenBattleFighters(sectorWarId, [session.p1Name, session.p2Name ?? '']);
                await noteCalledOffOpenDuel(sectorWarId, me, session.open.target, now);
            }
            // A void duel can no longer start, so its notice must not route the
            // target into it after a reload.
            await releaseOpenBattleNotice(session.open.target, engageId);
        } else if (action === 'join' && named && safeName(session.open.target) === safeName(me)) {
            const resolution = await resolveDeck(me, ids(body.deck ?? body.defaultDeck), admin);
            if (!resolution) return { status: 400, body: { error: 'No legal 40-card Chronicle deck is available.' } };
            if (seat === 'p1') session.p1Deck = resolution.deck;
            else session.p2Deck = resolution.deck;
            session.state = createMatch(session.p1Name, session.p1Deck, session.p2Name ?? '', session.p2Deck ?? [], Math.random, now);
            session.status = 'active';
            session.participation = { startedAt: now, p1Actions: 0, p2Actions: 0 };
            session.updatedAt = now;
            await saveSession(session);
            // The match is live: its presence now proves both duelists are in a
            // battle (api/card-clash/_presence.ts), so the holds are done, and so
            // is the notice that brought the target here.
            await releaseOpenBattleFighters(sectorWarId, [session.p1Name, session.p2Name ?? '']);
            await releaseOpenBattleNotice(me, engageId);
            return { status: 200, body: { ...versionEcho(resolution), session: projectMatchForViewer(session.state, seat) } };
        }
    }
    if (session.status === 'awaiting-target' || session.status === 'void') {
        return { status: 200, body: { session: openWaiting(session, seat) } };
    }

    // A live or finished match runs exactly like the table's: the shared clock,
    // the same moves, and the same once-only scoring when it ends.
    let committed: CardCpCommitted = {};
    if (timeout(session, now) || (session.status === 'done' && !session.appliedToContest)) committed = await persist(session);
    else if (session.status === 'done') committed = await settlePoints(session);
    if (action === 'state' || action === 'join' || action === 'cancel') {
        const points = await pointsReply(session, me, admin, committed);
        return { status: 200, body: { ...points, session: seatedProjection(session, seat), ...warResultOf(session) } };
    }
    if (!session.state || session.status !== 'active') return { status: 409, body: { error: 'This battle is over.' } };
    if (!ACTIONS.has(action)) return { status: 400, body: { error: `Unknown action: ${action}` } };
    const requested = intent(body, action);
    const applied = applyAction(session.state, seat, requested, now);
    if (!applied.ok) return { status: 400, body: { error: applied.error } };
    session.state = applied.state;
    session.status = applied.state.status === 'complete' ? 'done' : 'active';
    session.updatedAt = now;
    noteMove(session, seat, requested.action, now);
    const moved = await persist(session);
    // The player moved against a Cinderhold NPC: prompt its seat now rather
    // than at the next sweep (a response window lasts only 15 s). Not awaited,
    // so it runs once this request has released the duel's lock.
    if (!isNpcAccount(me) && isNpcAccount(safeName(session.p2Name ?? '')) && session.status === 'active') {
        void withoutKvLeaseContext(() => runBackgroundWork(async () => {
            await (await import('../_npc-card-duel-driver.js')).kickNpcCardDuel(engageId);
        })).catch(() => undefined);
    }
    const points = await pointsReply(session, me, admin, moved);
    return { status: 200, body: { ...points, session: projectMatchForViewer(session.state, seat), ...warResultOf(session) } };
}

/** Sector-war Chronicle Showdown; p1 is always attacker and the contest consumes only the shared engine winner. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    if (!villageWarMapEnabled()) return res.status(404).json({ error: 'Not found.' });
    const identity = await authedPlayerOrAdmin(req);
    if (!identity) return res.status(401).json({ error: 'Authentication required.' });
    if (!identity.admin && !(await enforceRateLimitKv(req, res, 'sector-card', 150, 60_000, identity.name))) return;
    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const action = String(body.action ?? '').toLowerCase();
        const sectorWarId = String(body.sectorWarId ?? '').trim();
        if (!sectorWarId) return res.status(400).json({ error: 'Missing sectorWarId.' });
        const me = identity.admin ? safeName(String(body.playerName ?? '')) : identity.name;
        // A Cinderhold NPC acts only inside an open war duel it was challenged
        // to, where the server plays its seat; it never opens a duel, sits at
        // the table or assaults a garrison (that could only be an admin).
        // A Cinderhold NPC's own token opens nothing but the open duels the
        // server plays for it, unless an admin controls it: then it fights like
        // any shinobi, and scores (owner ruling 2026-11-09).
        if (!identity.admin && isNpcAccount(me) && !cleanEngageId(body.engageId) && !(await isNpcPossessed(me))) {
            return res.status(403).json({ error: 'Cinderhold shinobi answer war duels in the field.' });
        }
        if (action === 'engage') {
            if (identity.admin) return res.status(403).json({ error: 'Open-world battles are fought by players.' });
            if (!(await enforceRateLimitKv(req, res, 'sector-card-engage', 6, 60_000, identity.name))) return;
            const engaged = await runEngage(me, sectorWarId, body);
            return res.status(engaged.status).json(engaged.body);
        }
        const engageId = cleanEngageId(body.engageId);
        if (engageId) {
            const open = await withKvLock(openKey(engageId), () => runOpenDuel(me, identity.admin, sectorWarId, engageId, action, body), { failClosed: true });
            return res.status(open.status).json(open.body);
        }
        if (body.garrison === true) {
            const g = await withKvLock(garrisonKey(sectorWarId), () => runGarrison(me, identity.admin, sectorWarId, action, body), { failClosed: true });
            return res.status(g.status).json(g.body);
        }
        const result = await withKvLock(sessionKey(sectorWarId), () => runTable(me, identity.admin, sectorWarId, action, body), { failClosed: true });
        return res.status(result.status).json(result.body);
    } catch (error) {
        if (error instanceof SectorWarPurseEvidenceUnavailableError) {
            return res.status(503).json({ error: 'Battle reward eligibility is temporarily unavailable. Try again in a moment.' });
        }
        // Lock contention is ordinary and retryable here — both duelists poll
        // the same table lock every two seconds — so it answers "busy" like
        // sector-war.ts and sector-pet.ts do, not a 500 that reads as an outage.
        if (error instanceof LockContendedError) {
            return res.status(503).json({ error: 'That card duel is busy right now. Try again in a moment.' });
        }
        console.error('[village/sector-card]', error);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
