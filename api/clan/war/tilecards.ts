import type { VercelRequest, VercelResponse } from '../../_vercel.js';
import { kv } from '../../_storage.js';
import { cors, safeName } from '../../_utils.js';
import { syncCardDuelPresence } from '../../card-clash/_presence.js';
import { authedPlayerOrAdmin } from '../../_auth.js';
import { enforceRateLimitKv } from '../../_ratelimit.js';
import { withKvLock } from '../../_lock.js';
import {
    applyFinalResult, settleElapsedClanWar, CLAN_WAR_REMATCH_COOLDOWN_SEC,
    clanWarCooldownKey, loadClanContext, type ChallengeResult, type ClanWar,
} from './_storage.js';
import { awardWarEndClanXp } from './_war-xp.js';
import { awardFinalizedWarPoints } from './_war-points.js';
import { resolveChronicleDeckWithSave, type ChronicleDeckResolution } from '../../card-clash/_deck.js';
import { recordFreePlayParticipation, type FreePlayParticipation } from '../../card-clash/_freeplay-legacy.js';
import { cardCpReply, ensureCardPvpCpCredit, settleCardCpCredit, type CardCpCommitted, type CardCpCredit } from '../../card-clash/_card-cp.js';
import { isNpcAccount } from '../../../shared/npc-village-roster.js';
import { isNpcPossessed } from '../../_npc-possession.js';
import {
    CHRONICLE_RULES_VERSION, advanceExpiredChronicleTurn, applyAction, createMatch,
    projectMatchForViewer,
    type ChronicleActionIntent, type ChronicleMatch, type ChronicleSideKey,
} from '../../../shared/chronicle-duel.js';

const ACTIONS = new Set(['normal-summon','set-monster','flip-summon','change-position','activate-magic','set-trap','activate-trap','pass-response','advance-phase','start-battle','attack','enter-main-2','enter-end-phase','end-turn','forfeit']);
const SESSION_TTL_SEC = 2 * 60 * 60;
type Session = {
    rulesVersion: typeof CHRONICLE_RULES_VERSION; warId: string; challengeId: string;
    p1Name: string; p1Clan: string; p1Deck: string[]; p2Name?: string; p2Clan?: string; p2Deck?: string[];
    state?: ChronicleMatch; status: 'awaiting-p2' | 'active' | 'done'; createdAt: number; updatedAt: number;
    /** Who played the duel out, by the free-play rules (api/card-clash/_freeplay-legacy.ts). */
    participation?: FreePlayParticipation;
    /** Chronicle Point outbox for the two duelists (api/card-clash/_card-cp.ts). */
    cpCredit?: CardCpCredit;
    /** An admin played a Cinderhold clan shinobi's seat: the duel's Chronicle Points pay nobody. */
    npcControlled?: boolean;
};
const sessionKey = (id: string) => `cw-tilecards:${id}`;
/** One duel per session row: a challenge whose row expired and was re-dealt is a new duel. */
const pointsReceiptId = (session: Session) => `card-pvp:cw:${session.challengeId}:${session.createdAt}`;
/** Pay (or retry) the finished duel's Chronicle Points. Idempotent; persists the row when it moved. */
async function settlePoints(session: Session): Promise<CardCpCommitted> {
    if (session.status !== 'done') return {};
    const prepared = ensureCardPvpCpCredit(session, pointsReceiptId(session), 'war');
    const points = await settleCardCpCredit(session.cpCredit);
    if (prepared || points.changed) await kv.set(sessionKey(session.challengeId), session, { ex: SESSION_TTL_SEC });
    return points.committed;
}
/** The viewer's Chronicle Point result, and their fresh save once after it committed. */
async function pointsReply(session: Session, viewer: string, admin: boolean, committed?: CardCpCommitted): Promise<Record<string, unknown>> {
    if (session.status !== 'done') return {};
    const reply = await cardCpReply(session.cpCredit, viewer, { committed, deliver: !admin });
    if (reply.changed) await kv.set(sessionKey(session.challengeId), session, { ex: SESSION_TTL_SEC });
    return reply.body;
}
function submittedIds(value: unknown): string[] { if (!Array.isArray(value)) return []; return value.flatMap((entry) => typeof entry === 'string' ? [entry] : entry && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string' ? [String((entry as { id: string }).id)] : []); }
function index(value: unknown): number | undefined { const n = Number(value); return Number.isFinite(n) ? Math.floor(n) : undefined; }
// Deck resolution WRITES the player's save (starter grants + the approved deck)
// and therefore advances `_saveVersion`. The join response must echo that new
// version — authFetch's observeSaveVersion picks `_saveVersion` off any JSON
// body and advances the client's base version. Dropping it left the client
// echoing a stale `_baseSaveVersion` on its next autosave, which 409s and
// reconciles by replacing local progress with the server copy.
async function resolveDeck(name: string, requested: string[], admin: boolean): Promise<ChronicleDeckResolution | null> {
    return resolveChronicleDeckWithSave(name, requested, admin);
}
function versionEcho(resolution: ChronicleDeckResolution): Record<string, number> {
    return resolution.saveVersion === undefined ? {} : { _saveVersion: resolution.saveVersion };
}
function winnerResult(session: Session, challenge: { fromClan: string }): ChallengeResult {
    const winner = session.state?.winner;
    if (!winner || winner === 'draw') return 'draw';
    const clan = winner === 'p1' ? session.p1Clan : session.p2Clan;
    return clan === challenge.fromClan ? 'from-wins' : 'to-wins';
}
async function persistAndFinalize(session: Session): Promise<CardCpCommitted> {
    await kv.set(sessionKey(session.challengeId), session, { ex: SESSION_TTL_SEC });
    await syncCardDuelPresence(kv, sessionKey(session.challengeId), session, SESSION_TTL_SEC); // F01
    if (session.status !== 'done' || !session.state?.winner) return {};
    const warKey = `clan-war:${session.warId}`;
    let timedOut: ClanWar | undefined;
    const finalized = await withKvLock(warKey, async () => {
        const fresh = await kv.get<ClanWar>(warKey); if (!fresh) return null;
        const { war, closed } = await settleElapsedClanWar(warKey, fresh);
        timedOut = closed;
        if (war.endedAt) return null;
        const challenge = war.pendingChallenges.find((item) => item.id === session.challengeId);
        if (!challenge || challenge.status !== 'accepted') return null;
        const now = session.updatedAt; const applied = applyFinalResult(war, challenge, winnerResult(session, challenge), now);
        await kv.set(warKey, applied.war);
        if (applied.warJustEnded) await kv.set(clanWarCooldownKey(applied.war.clans[0], applied.war.clans[1]), now, { ex: CLAN_WAR_REMATCH_COOLDOWN_SEC });
        return applied;
    });
    if (timedOut) await awardWarEndClanXp(timedOut).catch(error => console.error('[clan/war/tilecards] clan-xp award failed', error));
    if (finalized) {
        if (finalized.war.campaign) await awardFinalizedWarPoints({war:finalized.war,challenge:finalized.completed},'');
        if (finalized.warJustEnded) await awardWarEndClanXp(finalized.war).catch((error) => console.error('[clan/war/tilecards] clan-xp award failed', error));
    }
    // The duel's own Chronicle Points, whatever the war made of the result.
    return settlePoints(session);
}
// The shared clock: passes expired turns, and forfeits a duelist who misses two
// in a row (shared/chronicle-duel.ts advanceExpiredChronicleTurn). The war then
// settles that forfeit like any other result (persistAndFinalize).
function advanceTimeout(session: Session, now: number): boolean {
    if (!session.state || session.state.status !== 'active') return false;
    const state = advanceExpiredChronicleTurn(session.state, now);
    if (state === session.state) return false;
    session.state = state; session.status = state.status === 'complete' ? 'done' : 'active'; session.updatedAt = now;
    // A clock ending (the two-miss walk-out forfeit) is not a played duel.
    if (session.status === 'done' && session.participation) session.participation.endedBy = 'timeout';
    return true;
}
/** Campaign closure drives the same authoritative clock even when duelists disconnect. */
export async function reconcileClanWarCardDuel(challengeId: string, now = Date.now()): Promise<Session | null> {
    return withKvLock(sessionKey(challengeId), async () => {
        const session = await kv.get<Session>(sessionKey(challengeId));
        if (!session || session.rulesVersion !== CHRONICLE_RULES_VERSION) return null;
        if (advanceTimeout(session, now) || session.status === 'done') await persistAndFinalize(session);
        return session;
    }, {failClosed:true});
}
function actionIntent(body: Record<string, unknown>, action: string): ChronicleActionIntent { return { action, handIndex:index(body.handIndex),zoneIndex:index(body.zoneIndex),tributeZoneIndexes:Array.isArray(body.tributeZoneIndexes)?body.tributeZoneIndexes.map(index).filter((n):n is number=>n!==undefined):undefined,attackerZoneIndex:index(body.attackerZoneIndex),targetZoneIndex:body.targetZoneIndex===null?null:index(body.targetZoneIndex),targetSide:body.targetSide==='p1'||body.targetSide==='p2'?body.targetSide:undefined,graveyardIndex:index(body.graveyardIndex),...(body.position==='attack'||body.position==='defense'?{position:body.position}:{})}; }

/** Clan-war Chronicle Showdown. The shared rules engine computes the only result accepted by war settlement. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req); if (req.method === 'OPTIONS') return res.status(200).end(); if (req.method !== 'POST') return res.status(405).end();
    const identity = await authedPlayerOrAdmin(req); if (!identity) return res.status(401).json({ error: 'Authentication required.' });
    if (!identity.admin && !(await enforceRateLimitKv(req,res,'cw-tilecards',150,60_000,identity.name))) return;
    try {
        const body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>;
        const action = String(body.action ?? '').toLowerCase(); const warId = String(body.warId ?? '').trim(); const challengeId = String(body.challengeId ?? '').trim();
        if (!warId || !challengeId) return res.status(400).json({ error: 'Missing warId or challengeId.' });
        // `me` names this duelist everywhere below: its seat, its deck, and the save its
        // Chronicle Points pay into. The display name is kept for the board only when it
        // reduces to the authenticated account; otherwise the account slug is used, so a
        // display name that differs from its account can never point at another save.
        const context = await loadClanContext(identity.admin ? '' : identity.name);
        const me = identity.admin ? safeName(String(body.playerName ?? ''))
            : context.name && safeName(context.name) === safeName(identity.name) ? context.name : identity.name;
        const result = await withKvLock(sessionKey(challengeId), async () => {
            let session = await kv.get<Session>(sessionKey(challengeId)); const now = Date.now();
            if (session && session.rulesVersion !== CHRONICLE_RULES_VERSION) return { status:409 as const,body:{error:'This duel used retired rules; start a new duel.'} };
            const autoAdvanced = session ? advanceTimeout(session, now) : false;
            const viewer: ChronicleSideKey | null = session ? safeName(session.p1Name)===safeName(me)?'p1':session.p2Name&&safeName(session.p2Name)===safeName(me)?'p2':null : null;
            // A duelist's (or an admin's) request keeps what the clock settled even when that request is refused below.
            // Nobody else moves a duel's clock: their requests are refused and write nothing. A state poll persists it itself.
            if (session && autoAdvanced && action !== 'state' && (viewer || identity.admin)) await persistAndFinalize(session);
            if (action === 'state') { if (!session) return {status:404 as const,body:{error:'No duel session yet.'}}; if (!viewer && !identity.admin) return {status:403 as const,body:{error:'Only duelists may inspect this duel.'}}; const committed = autoAdvanced ? await persistAndFinalize(session) : await settlePoints(session); const points = await pointsReply(session, me, identity.admin, committed); const side = viewer ?? 'p1'; return {status:200 as const,body:{...points,session:session.state?projectMatchForViewer(session.state,side):{rulesVersion:CHRONICLE_RULES_VERSION,status:session.status,viewerSide:side}}}; }
            if (action === 'join' || action === 'submit-deck') {
                const war = await kv.get<ClanWar>(`clan-war:${warId}`); if (!war) return {status:404 as const,body:{error:'War not found.'}};
                const challenge = war.pendingChallenges.find((item)=>item.id===challengeId); if (!challenge) return {status:404 as const,body:{error:'Challenge not found.'}};
                if (challenge.mode !== 'tilecards' || challenge.status !== 'accepted') return {status:409 as const,body:{error:'The card challenge is not active.'}};
                if (!session) {
                    const { campaignBattleAdmissionError } = await import('./_campaign-queue.js');
                    const error = await campaignBattleAdmissionError(war, challenge, now);
                    if (error) return { status:409 as const,body:{error} };
                }
                // Campaign matches seat ACCOUNT slugs, and `me` may be the display name
                // ("Kaede Morrow" lowercased was never "kaedemorrow", so spaced names
                // were refused). Compare slugs; `me` always reduces to the account.
                const lower=safeName(me); const from=safeName(challenge.fromPlayer??'')===lower||safeName(challenge.fromPlayer2??'')===lower; const to=safeName(challenge.acceptedPlayer??'')===lower||safeName(challenge.acceptedPlayer2??'')===lower;
                if (!identity.admin && !from && !to) return {status:403 as const,body:{error:'Only an accepted participant can join.'}};
                const clan = from ? challenge.fromClan : (war.clans.find(item => item !== challenge.fromClan) ?? '');
                // Resolving a deck also grants starter cards and writes a save.
                // Only do that for a new seat, after checking both sides.
                if (session && viewer) {
                    const projection = session.state ? projectMatchForViewer(session.state, viewer)
                        : { rulesVersion: CHRONICLE_RULES_VERSION, status: session.status, viewerSide: viewer };
                    return { status: 200 as const, body: { session: projection } };
                }
                if (session && (session.status !== 'awaiting-p2' || session.p1Clan === clan)) {
                    return { status: 403 as const, body: { error: 'The opposing seat is unavailable.' } };
                }
                const resolution = await resolveDeck(me, submittedIds(body.deck ?? body.defaultDeck), identity.admin);
                if (!resolution) return { status: 400 as const, body: { error: 'No legal 40-card Chronicle deck is available.' } };
                const deck = resolution.deck;
                const version = versionEcho(resolution);
                // A Cinderhold clan shinobi an admin is playing: as in every NPC card duel, the duel pays nobody Chronicle Points.
                const controlled=isNpcAccount(me)&&await isNpcPossessed(me,now);
                if(!session){session={rulesVersion:CHRONICLE_RULES_VERSION,warId,challengeId,p1Name:me,p1Clan:clan,p1Deck:deck,status:'awaiting-p2',createdAt:now,updatedAt:now,...(controlled?{npcControlled:true}:{})};await kv.set(sessionKey(challengeId),session,{ex:SESSION_TTL_SEC});await syncCardDuelPresence(kv,sessionKey(challengeId),session,SESSION_TTL_SEC);return{status:200 as const,body:{...version,session:{rulesVersion:CHRONICLE_RULES_VERSION,status:session.status,viewerSide:'p1'}}};}
                if(controlled)session.npcControlled=true;
                session.p2Name=me;session.p2Clan=clan;session.p2Deck=deck;session.state=createMatch(session.p1Name,session.p1Deck,me,deck,Math.random,now);session.status='active';session.participation={startedAt:now,p1Actions:0,p2Actions:0};session.updatedAt=now;await kv.set(sessionKey(challengeId),session,{ex:SESSION_TTL_SEC});await syncCardDuelPresence(kv,sessionKey(challengeId),session,SESSION_TTL_SEC);return{status:200 as const,body:{...version,session:projectMatchForViewer(session.state,'p2')}};
            }
            if(!session||!session.state)return{status:404 as const,body:{error:'No active duel session.'}}; const side=viewer??(identity.admin?(body.side==='p2'?'p2':'p1'):null); if(!side)return{status:403 as const,body:{error:'Only the two duelists can act.'}};
            if(!ACTIONS.has(action))return{status:400 as const,body:{error:`Unknown action: ${action}`}}; const requested=actionIntent(body,action); const applied=applyAction(session.state,side,requested,now);if(!applied.ok)return{status:400 as const,body:{error:applied.error}};
            // An admin (its password, or the NPC's control token) moving a Cinderhold clan shinobi's seat at any
            // point of the duel, not only at its join: from then on the duel pays nobody (api/card-clash/_card-cp.ts).
            const seatName=safeName(String(side==='p1'?session.p1Name:session.p2Name??''));
            if(!session.npcControlled&&isNpcAccount(seatName)&&(identity.admin||(viewer&&await isNpcPossessed(seatName,now))))session.npcControlled=true;
            session.state=applied.state;session.status=applied.state.status==='complete'?'done':'active';session.updatedAt=now;
            session.participation=recordFreePlayParticipation(session.participation??{startedAt:now,p1Actions:0,p2Actions:0},side,requested.action,session.status==='done');
            const committed=await persistAndFinalize(session);const points=await pointsReply(session,me,identity.admin,committed);return{status:200 as const,body:{...points,session:projectMatchForViewer(session.state,side)}};
        },{failClosed:true}); return res.status(result.status).json(result.body);
    } catch(error){console.error('[clan/war/tilecards]',error);return res.status(500).json({error:'Internal server error.'});}
}
