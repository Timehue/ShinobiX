import type { VercelRequest, VercelResponse } from "../_vercel.js";
import { authedPlayerOrAdmin } from "../_auth.js";
import { kv } from "../_storage.js";
import { cors, safeName } from "../_utils.js";
import { enforceRateLimitKv } from "../_ratelimit.js";
import {
    FIRST_PACT_MIN_LEVEL,
    FIRST_PACT_WORLD_HEIGHT,
    FIRST_PACT_WORLD_WIDTH,
    firstPactAuraStoneParts,
    firstPactAuraStonesOwed,
    firstPactDistrictAt,
    firstPactEarnedTitleKeys,
    firstPactExhibitionOpen,
    type FirstPactAuraParts,
    type FirstPactProgress,
} from "../../shared/first-pact-contract.js";
import { FIRST_PACT_TITLES } from "../_titles-registry.js";
import { mutatePlayerSave } from "../save/_mutate-player-save.js";
import { recordEconomySaveDeltas } from '../_economy.js';
import {
    checkpointFirstPact,
    readFirstPactProgress,
    startFirstPactUnbrokenForPlayer,
    abandonFirstPactUnbrokenForPlayer,
    FIRST_PACT_COURT_CAMPAIGN_ACTIONS,
    FIRST_PACT_COURT_CAMPAIGN_CLOSED,
} from "./_state.js";
import {
    ExhibitionError,
    abandonExhibition,
    draftExhibition,
    exhibitionView,
    orderExhibition,
    readExhibition,
    startExhibition,
    swapExhibition,
} from "./_exhibition.js";
import { settlePendingRunBattle } from "./_pending-run-battle.js";
import { actJourney, previousCourtBattle } from './_journey-world.js';
import { heartbeatJourney, leaveJourney, readJourneyRoster, visitJourney } from './_journey-presence.js';
import { answerRoadInvite, inviteOnRoad, roadInvitation } from './_journey-spar.js';
import { JourneyError, journeyOptions, requireCourtRegistrar } from './_journey-party.js';
import { journeyCompanionRecords } from './_journey-battle.js';
import { regionRecords, techniqueRecords } from './_journey-records.js';
import { settleJourneyTraining } from './_journey-training.js';
import { journeyStorageKeys, listJourneyStorage, withStoredCompanions } from './_journey-storage.js';
import { grantItemsToCharacter } from '../missions/_mission-catalog.js';
import { hasAllJourneyNotes, JOURNEY_ROADS, type JourneyProgress } from '../../shared/first-pact-journey.js';

import {readActivePetEncounter} from '../pet/_active-encounter.js';
import {openMeadowBinding,pendingMeadowBinding} from './_journey-binding.js';
import {GROVE_AREA, groveDay} from '../../shared/first-pact-grove.js';


/**
 * The only thing the crossing pays out into the wider game.
 *
 * First Pact battles are sealed reward-ineligible on purpose -- a level-100
 * campaign that paid per fight would be a faucet -- so what a finished crossing
 * grants is cosmetic and once-ever: titles, credited from the STORED progress
 * rather than anything the client said, into the server-owned vault the save
 * sanitizer re-injects and the registry marks wearable.
 *
 * The player is not made to wear one. Which title is worn is theirs to choose
 * from the profile, the same as every other earned title.
 *
 * The story beat commits before this separate save mutation. A failed mutation
 * therefore returns a retryable response, and an exact completion replay calls
 * this idempotent grant again without reopening any other story transition.
 *
 * The committed character and `_saveVersion` come back together. The client
 * adopts that pair atomically, so a version observation can never move ahead
 * of the title and currency snapshot it describes.
 *
 * Aura Stones ride in the SAME mutation. Each part of the reward is paid once,
 * and `firstPactAuraPaid` records which parts have been paid. That stamp is the
 * idempotency key: it is server-owned (the save sanitizer copies the stored
 * value over anything a client sends), and because the stamp and the currency
 * are one closure the stones can never land without the record that says so.
 *
 * On the Six Shrines journey the parts are the closed journey (`base`), every
 * road note (`writs`) and a spur fight won on every road (`stable`). Nothing
 * pays until the journey closes (owner ruling 2026-12-06); a note or spur
 * finished after that pays once, when it is earned. The field names are the
 * court campaign's, kept so stamps already on saves still read correctly.
 * Before the stamp existed, `Pactbound` was the only key, so an old court run
 * that finished a writ or the stable afterwards credited its title but never
 * its stones.
 */
type AuraPaid = FirstPactAuraParts;

function storedAuraPaid(
    character: Record<string, unknown>,
    vault: readonly string[],
    progress: FirstPactProgress,
): { paid: AuraPaid; stamped: boolean; optionalHeld: boolean } {
    const raw = character.firstPactAuraPaid;
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const record = raw as Record<string, unknown>;
        return { paid: { base: record.base === true, writs: record.writs === true, stable: record.stable === true }, stamped: true,
            optionalHeld: record.optionalHeld === true };
    }
    // A crossing closed before the stamp existed. What was paid then cannot be
    // proven, and the owner ruled no backfill: every part already earned counts
    // as paid, and only parts earned from here on pay.
    if (FIRST_PACT_TITLES.complete && vault.includes(FIRST_PACT_TITLES.complete)) {
        return { paid: { ...firstPactAuraStoneParts(progress), base: true }, stamped: false,
            optionalHeld: progress.journey?.veteran === true && progress.mainStep !== 'complete' };
    }
    return { paid: { base: false, writs: false, stable: false }, stamped: false, optionalHeld:false };
}

async function grantFirstPactCompletion(
    playerName: string,
    progress: FirstPactProgress,
): Promise<
    | { ok: true; titles: string[]; auraStones: number; character: Record<string, unknown>; saveVersion: number }
    | { ok: false }
> {
    const earned = firstPactEarnedTitleKeys(progress)
        .map((key) => FIRST_PACT_TITLES[key])
        .filter((title): title is string => typeof title === "string" && title.length > 0);
    const parts = firstPactAuraStoneParts(progress);
    const j = progress.journey;
    if (j) {
        // Owner ruling 2026-12-06: every part pays only once the journey is
        // closed, as the court campaign paid nothing before its end. Notes and
        // spurs finished after closing still pay, once, when they are earned.
        const everyNote = hasAllJourneyNotes(j);
        const spurOnEveryRoad = JOURNEY_ROADS.every(r => ['-spur-a','-spur-b'].some(suffix=>j.cleared.includes(r.id+suffix)));
        parts.base ||= j.closed;
        parts.writs ||= j.closed && everyNote;
        parts.stable ||= j.closed && spurOnEveryRoad;
        if (j.closed && !earned.includes(FIRST_PACT_TITLES.complete)) earned.push(FIRST_PACT_TITLES.complete);
        // Owner ruling 2026-12-06: the court's Thorough title maps to the same
        // journey goals its Aura parts do (every road note, and a spur fight won
        // on every road), so one set of goals earns both. Vow titles stay legacy.
        if (j.closed && everyNote && spurOnEveryRoad && !earned.includes(FIRST_PACT_TITLES.thorough)) earned.push(FIRST_PACT_TITLES.thorough);
    }
    if ((!earned.length && !parts.writs && !parts.stable) || !playerName) return { ok: false };
    try {
        const mutation = await mutatePlayerSave<{ titles: string[]; auraStones: number }>(playerName, ({ character }) => {
            const vault = Array.isArray(character.serverTitles)
                ? (character.serverTitles as unknown[]).filter((t): t is string => typeof t === "string")
                : [];
            const fresh = earned.filter((title) => !vault.includes(title));
            const { paid, stamped, optionalHeld } = storedAuraPaid(character, vault, progress);
            // A title-only record cannot establish which optional parts already paid.
            // Keep these bits available for reconciliation against the original ledger.
            const payable = optionalHeld ? { ...parts, writs:false, stable:false } : parts;
            const payStones = Math.max(0, Math.floor(firstPactAuraStonesOwed(payable, paid)));
            const nextPaid = {
                base: paid.base || payable.base,
                writs: paid.writs || payable.writs,
                stable: paid.stable || payable.stable,
                ...(optionalHeld ? { optionalHeld:true } : {}),
            };
            const stampChanged = !stamped
                || nextPaid.base !== paid.base || nextPaid.writs !== paid.writs || nextPaid.stable !== paid.stable;
            const trained = settleJourneyTraining(character,j?.closed && j.finalists && j.finalProof ? { proof:j.finalProof,finalists:j.finalists } : undefined);
            if (!fresh.length && !payStones && !stampChanged && trained === character) {
                return { ok: true, character, value: { titles: [], auraStones: 0 }, write: false };
            }
            const held = Number(character.auraStones);
            return {
                ok: true,
                value: { titles: fresh, auraStones: payStones },
                character: {
                    ...trained,
                    serverTitles: [...vault, ...fresh],
                    firstPactAuraPaid: nextPaid,
                    ...(payStones ? { auraStones: (Number.isFinite(held) ? held : 0) + payStones } : {}),
                },
                // The Aura Stones the crossing paid (titles are not currency).
                afterCommit: (committed) => {
                    void recordEconomySaveDeltas({ txnBase: `first-pact.reward:${playerName}:v${committed._saveVersion}`, player: playerName, source: 'first-pact.reward', before: character, after: committed.character });
                },
            };
        });
        return mutation.ok
            ? {
                ok: true,
                titles: mutation.value.titles,
                auraStones: mutation.value.auraStones,
                character: mutation.character,
                saveVersion: mutation._saveVersion,
            }
            : { ok: false };
    } catch {
        return { ok: false };
    }
}

const FEN_SEALS = ["beast-seal-worn", "beast-seal-worn", "beast-seal-worn"];

/**
 * Fen hands over three Worn Beast Seals after his first bout, win or lose, once
 * per account. `firstPactSealGift` lands in the same save commit as the seals,
 * so a lost reply, a second tab or a restarted journey can never pay them twice.
 *
 * Play never waits for it. A write that fails is logged, and the next entry,
 * state read or acknowledged result tries again.
 */
async function grantFenSeals(playerName: string): Promise<{ seals: number; character: Record<string, unknown>; saveVersion: number } | null> {
    try {
        const mutation = await mutatePlayerSave<number>(playerName, ({ character }) => character.firstPactSealGift === true
            ? { ok: true, character, value: 0, write: false }
            : {
                ok: true, value: FEN_SEALS.length,
                character: { ...character, ...grantItemsToCharacter(character, FEN_SEALS), firstPactSealGift: true },
            });
        if (mutation.ok) return { seals: mutation.value, character: mutation.character, saveVersion: mutation._saveVersion };
        console.error("[first-pact/state] Fen's seals are still owed:", mutation.error);
    } catch (error) {
        console.error("[first-pact/state] Fen's seals are still owed:", error);
    }
    return null;
}

/** The companions a reply offers. Stored ones are attached to a private copy, so none reaches the save or the reply's character. */
async function choicesFor(playerName: string, character: Record<string, unknown>, j: JourneyProgress | undefined, walking = false) {
    const keys = !j ? [] : walking ? j.party : journeyStorageKeys(j);
    return journeyOptions(await withStoredCompanions(playerName, character, keys), j);
}

function finiteCoordinate(value: unknown, max: number): number | null {
    const parsed = Math.floor(Number(value));
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= max ? parsed : null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === "OPTIONS") return res.status(200).end();
    if (req.method !== "POST") return res.status(405).end();

    try {
        const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body ?? {});
        const playerName = safeName(String(body.playerName ?? ""));
        if (!playerName) return res.status(400).json({ error: "Invalid player name." });
        const identity = await authedPlayerOrAdmin(req, playerName);
        if (!identity) return res.status(401).json({ error: "Authentication required." });
        if (!identity.admin && identity.name !== playerName) {
            return res.status(403).json({ error: "Can only enter your own Celestial crossing." });
        }
        const action = String(body.action ?? "state");
        const [bucket, limit] = action === 'journey-walk' ? ['first-pact-walk', 300] as const
            : action.startsWith('journey-') ? ['first-pact-journey', 180] as const : ['first-pact-desk', 40] as const;
        if (!identity.admin && !(await enforceRateLimitKv(req, res, bucket, limit, 60_000, identity.name))) return;

        const save = await kv.get<Record<string, unknown>>(`save:${playerName}`);
        const character = save?.character as Record<string, unknown> | undefined;
        if (!character) return res.status(404).json({ error: "Character not found." });
        if (Math.floor(Number(character.level) || 0) < FIRST_PACT_MIN_LEVEL) {
            return res.status(403).json({
                error: `The First Pact unlocks at level ${FIRST_PACT_MIN_LEVEL}.`,
                requiredLevel: FIRST_PACT_MIN_LEVEL,
            });
        }

        let progress;
        // Titles credited by this call, so the screen can name what was earned
        // without ever being the thing that decides it.
        let grantedTitles: string[] = [];
        let grantedAuraStones = 0;
        let grantedSeals = 0;
        let grantedSaveVersion: number | undefined;
        let grantedCharacter: Record<string, unknown> | undefined;
        let repairCompletionGrant = false;
        // The court campaign was replaced by the Six Shrines. Its story actions
        // stay closed for every account, so its rewards are earned only on the
        // journey. Postgame (Exhibition, Standing Court, replays) is unaffected.
        if (FIRST_PACT_COURT_CAMPAIGN_ACTIONS.has(action)) {
            return res.status(410).json({ error: FIRST_PACT_COURT_CAMPAIGN_CLOSED });
        }
        const tab=typeof body.tab==='string'?body.tab.slice(0,80):'';
        if(action==='journey-leave'){leaveJourney(playerName,tab);return res.status(200).json({ok:true});}
        if(action==='journey-companions'){
            const {journey}=await readFirstPactProgress(playerName);
            return res.status(200).json({companions:journey?journeyCompanionRecords(journey,await withStoredCompanions(playerName,character,journeyStorageKeys(journey))):[]});
        }
        if(action==='journey-records'){
            const {journey}=await readFirstPactProgress(playerName);
            return res.status(200).json(journey?{regions:regionRecords(journey),techniques:techniqueRecords(journey,await withStoredCompanions(playerName,character,journeyStorageKeys(journey)))}:{regions:[],techniques:[]});
        }
        // Browsing the Sanctuary changes nothing. Choosing from it still means standing at the bowls.
        if(action==='journey-storage')return res.status(200).json(await listJourneyStorage(playerName,character,body));
        if(action==='journey-wild'){
            const result=await openMeadowBinding(playerName,body.area,body.slot,body.revision);
            return res.status(200).json({...result,journeyChoices:await choicesFor(playerName,character,result.progress.journey)});
        }
        if(action==='journey-heartbeat'){
            const current=await readFirstPactProgress(playerName);
            return res.status(200).json({roster:current.journey?heartbeatJourney(playerName,tab,current.journey,Date.now(),character):null,
                ...(current.journey?.position.area===GROVE_AREA && {groveDay:groveDay(Date.now())}),
                ...(current.journey?.wildVisit?.templates && {meadowDay:groveDay(Date.now())}),
                invitation:await roadInvitation(playerName),sparRoom:current.journey?.spar?.room??null});
        }
        if (action.startsWith('journey-')) {
            if(action!=='journey-state'&&action!=='journey-enter'&&(await readActivePetEncounter(playerName))?.journeyArea)throw new JourneyError('Finish the wild encounter first.');
            if(action==='journey-invite'||action==='journey-answer'){
                if(action==='journey-invite')await inviteOnRoad(playerName,body.target);
                else await answerRoadInvite(playerName,safeName(String(body.from??'')),body.accept===true,body.expires);
                const current=await readFirstPactProgress(playerName);
                return res.status(200).json({ok:true,progress:current,journeyChoices:await choicesFor(playerName,character,current.journey),invitation:await roadInvitation(playerName)});
            }
            if(action==='journey-state'||action==='journey-enter'){
                const previousBattle=await previousCourtBattle(playerName);
                if(previousBattle){
                    const current=await readFirstPactProgress(playerName);
                    return res.status(200).json({ok:true,previousBattle,progress:current,journeyChoices:await choicesFor(playerName,character,current.journey)});
                }
            }
            progress = await actJourney(playerName,character,body);
            const j=progress.journey;
            if(action==='journey-state'&&j?.drillResult&&!j.drill){
                const refreshed=await kv.get<{character:Record<string,unknown>;_saveVersion:number}>('save:'+playerName);
                if(refreshed){grantedCharacter=refreshed.character;grantedSaveVersion=refreshed._saveVersion;}
            }
            const entering=action==='journey-state'||action==='journey-enter';
            if(j?.rival?.firstBout==='faced'&&(entering||action==='journey-ack-result')){
                if(character.firstPactSealGift!==true){
                    const gift=await grantFenSeals(playerName);
                    if(gift){grantedSeals=gift.seals;grantedCharacter=gift.character;grantedSaveVersion=gift.saveVersion;}
                }else if(entering&&!grantedCharacter&&!j.cleared.includes('floodbell-handler')){
                    // The reply that announced the seals may have been lost, so for a while the
                    // screen is still handed the save that holds them.
                    grantedCharacter=character;grantedSaveVersion=Number(save!._saveVersion??0);
                }
            }
            // Notes and spurs pay nothing until the journey closes (owner ruling
            // 2026-12-06), so an open journey has no grant to repair; asking for
            // one would find nothing owed and refuse the action with a 503.
            repairCompletionGrant = action!=='journey-walk' && j?.closed===true
                || ((progress.mainStep==='complete'||j?.veteran===true) && (action==='journey-enter' || action==='journey-state'));
        } else if (action === "state") {
            progress = await readFirstPactProgress(playerName);
            repairCompletionGrant = progress.mainStep === "complete";
        } else if (action.startsWith("exhibition-")) {
            // Orin's Stable Exhibition. Every rental and trade is read back from
            // the server's own run record; the browser only names ids from it.
            // A round walked away from settles first, so a fresh draft or a
            // withdrawal cannot bury a loss the run already took.
            let current = await readFirstPactProgress(playerName);
            if (current.journey) requireCourtRegistrar(current.journey);
            if ((action === "exhibition-start" || action === "exhibition-abandon") && await settlePendingRunBattle(
                playerName, undefined, action === "exhibition-abandon" ? body.runId : undefined,
            )) {
                current = await readFirstPactProgress(playerName);
            }
            try {
                if (action === "exhibition-start") await startExhibition(playerName, current);
                else if (action === "exhibition-draft") await draftExhibition(playerName, body.petIds, Date.now(), body.runId);
                else if (action === "exhibition-order") await orderExhibition(playerName, body.petIds, Date.now(), body.runId);
                else if (action === "exhibition-swap") await swapExhibition(playerName, body.outPetId, body.inPetId, Date.now(), body.runId);
                else if (action === "exhibition-abandon") await abandonExhibition(playerName, Date.now(), body.runId);
                else return res.status(400).json({ error: "Unknown Exhibition action." });
            } catch (error) {
                // The run as it stands rides along, so a refused action never
                // leaves the ledger showing a draft or trade that is gone.
                if (error instanceof ExhibitionError) {
                    return res.status(error.status).json({ error: error.message, progress: current, exhibition: exhibitionView(await readExhibition(playerName)) });
                }
                throw error;
            }
            progress = current;
        } else if (action === "replay-unbroken-start" || action === "replay-unbroken-abandon") {
            // Settled against the attempt it belongs to, before a new one begins.
            const current = await readFirstPactProgress(playerName);
            if (current.journey) {
                if (action === "replay-unbroken-start") throw new JourneyError("Start a Six Shrines Unbroken run at the tournament registrar.");
                requireCourtRegistrar(current.journey);
            }
            await settlePendingRunBattle(playerName);
            if (current.mainStep !== "complete") {
                return res.status(409).json({ error: "The Court replays its arguments only after the crossing is closed.", progress: current });
            }
            progress = action === "replay-unbroken-start"
                ? await startFirstPactUnbrokenForPlayer(playerName, body.hard === true)
                : await abandonFirstPactUnbrokenForPlayer(playerName);
        } else if (action === "checkpoint") {
            const position = body.position && typeof body.position === "object" && !Array.isArray(body.position)
                ? body.position as Record<string, unknown>
                : null;
            const x = finiteCoordinate(position?.x, FIRST_PACT_WORLD_WIDTH - 1);
            const y = finiteCoordinate(position?.y, FIRST_PACT_WORLD_HEIGHT - 1);
            if (x == null || y == null) {
                return res.status(400).json({ error: "Invalid Sunken Court checkpoint." });
            }
            const result = await checkpointFirstPact(playerName, { x, y, district: firstPactDistrictAt({ x, y }) });
            if (!result.checkpointed) {
                return res.status(409).json({ error: "Cross the Celestial threshold before recording a city checkpoint.", progress: result.progress });
            }
            progress = result.progress;
        } else {
            return res.status(400).json({ error: "Unknown First Pact action." });
        }

        if (repairCompletionGrant) {
            const granted = await grantFirstPactCompletion(playerName, progress);
            if (!granted.ok) {
                return res.status(503).json({
                    error: "The crossing is preserved, but its reward could not be recorded. Try again.",
                    progress,
                });
            }
            grantedTitles = granted.titles;
            grantedAuraStones = granted.auraStones;
            grantedCharacter = granted.character;
            grantedSaveVersion = granted.saveVersion;
        }

        // The postgame run rides along once the crossing is closed, so the
        // screen never shows a stale draft, trade or round.
        const exhibition = firstPactExhibitionOpen(progress) && action!=='journey-walk' ? exhibitionView(await readExhibition(playerName)) : null;

        res.setHeader("Cache-Control", "private, no-store");
        return res.status(200).json({
            ok: true,
            progress,
            ...(action.startsWith('journey-') ? { journeyChoices: await choicesFor(playerName,grantedCharacter ?? character,progress.journey,action==='journey-walk') } : {}),
            ...(action.startsWith('journey-') && progress.journey && tab ? {roster: action==='journey-state'
                ? readJourneyRoster(playerName,progress.journey,Date.now())
                : (action==='journey-enter'?visitJourney:heartbeatJourney)(playerName,tab,progress.journey,Date.now(),grantedCharacter??character)} : {}),
            ...(['journey-state','journey-enter'].includes(action)?{binding:await pendingMeadowBinding(playerName,progress)}:{}),
            ...(exhibition ? { exhibition } : {}),
            ...(grantedTitles.length ? { grantedTitles } : {}),
            ...(grantedAuraStones ? { grantedAuraStones } : {}),
            ...(grantedSeals ? { grantedSeals } : {}),
            ...(grantedCharacter ? { character: grantedCharacter } : {}),
            ...(grantedSaveVersion === undefined ? {} : { _saveVersion: grantedSaveVersion }),
        });
    } catch (error) {
        if (error instanceof JourneyError) return res.status(error.status).json({ error: error.message });
        console.error("[first-pact/state]", error);
        return res.status(500).json({ error: "The Celestial crossing could not be recorded." });
    }
}
