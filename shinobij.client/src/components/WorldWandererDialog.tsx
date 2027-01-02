import type { CSSProperties, ReactNode } from "react";
import { GameArtIcon } from "./GameArtIcon";
import { RoadBeastPreview } from "./RoadBeastPreview";
import type { Character } from "../types/character";
import {
    QUEST_BOSSES,
    metricLabel,
    questbookEntry,
    questbookStage,
    questbookStageText, questbookStageProgress,
} from "../lib/questbook";
import { epicAtPost, canOfferEpic } from "../lib/world-posts";
import { PET_MENTOR_WANDERER_ID, fieldLessonFor } from "../lib/pet-tutorial-mentor";
import { EpicBellCountdown } from "./EpicBellCountdown";
import {
    lockedQuestMetrics,
    questForWanderer,
    questMetricForId,
    type Wanderer,
} from "../lib/wanderers";
import { wandererAvatar } from "../lib/wanderer-art";
import {
    EMISSARY_BY_SLUG,
    EMISSARY_METRIC_LABELS,
    emissaryLoreLine,
    emissaryQuestById,
    type EmissaryQuestDef,
    type EmissarySlug,
} from "../lib/legacy-emissaries";
import { isStoryReckoningId } from "../lib/story-reckonings";
import { roadFleePriceLine } from "../lib/road-flee-api";
import { wandererForcesChoice, wandererKindLabel } from "../lib/road-cast";
import { EncounterDifficultyBadge } from './EncounterDifficultyBadge';
import type { OrdinaryPveEncounter } from '../../../shared/ordinary-pve-encounter';

import { banditAmbushReady } from '../../../shared/wanderer-roster';
import { BANDIT_TOLL_RYO, offersBanditToll } from '../../../shared/road-toll';
import { ordinaryWandererActions } from '../lib/ordinary-wanderer-actions';

type ActionResult = void | Promise<unknown>;
type WandererAction = (wanderer: Wanderer) => ActionResult;
const mutedTextColor="#9aa3b2";
const smallTextSize=".74rem";
const noteMargin="0 0 10px";
const compactTextSize=".78rem";
const choiceRow: CSSProperties = { display: "flex", gap: 8, justifyContent: "center" };
const wrappingChoiceRow: CSSProperties = { ...choiceRow, flexWrap: "wrap" };
const mutedAction: CSSProperties = { background: "transparent", borderColor: "var(--sj-border-soft)", color: mutedTextColor };
const questHint: CSSProperties = { fontSize: ".76rem", fontStyle: "italic", color: "var(--slate-300)", margin: noteMargin };
const shortNote: CSSProperties = { fontSize: ".8rem", margin: noteMargin };

export type WorldWandererDialogState = Readonly<{
    w: Wanderer;
    msg?: string;
    busy?: boolean;
    nemesis?: boolean;
    standingLine?: string;
    peace?: boolean;
    /** The exploration battle this hostile stands for (it is not a road wanderer). */
    ambush?: Readonly<{ sector: number; requestId: string }>;
    /** Minted on the first Flee, so a retry is never charged twice. */
    fleeId?: string;
    /** Why the last Fight or Flee did not go through; the choice stays open. */
    choiceError?: string;
    encounter?: OrdinaryPveEncounter;
}>;
export type WorldWandererDialogProps = Readonly<{
    wandererDialog: WorldWandererDialogState;
    character: Character;
    now: number;
    emissaryDayBucket: number;
    atWar: boolean;
    studyTomoe?: () => void;
    legacyTrial: ReactNode;
    /** What a Wandering Sage has noticed for this player: the quest lines he offers. Only the sage shows it. */
    sageOffer?: ReactNode;
    /** Opens the sage's Legacy offer, when it waits in this sector too. */
    sageLegacy?: () => void;
    closeWandererDialog: () => void;
    dismissWandererDialog: () => void;
    startWandererAttack: (wanderer: Wanderer, nemesis?: boolean) => ActionResult;
    fleeWanderer: WandererAction;
    tradeWithWanderer: WandererAction;
    askRoadRumor: WandererAction;
    askAngler: WandererAction;
    visitWandererMedic: WandererAction;
    startPatrolFight: WandererAction;
    followTracker: WandererAction;
    followTrackerTrail: WandererAction;
    abandonTrackerTrail: WandererAction;
    startWandererFavor: WandererAction;
    claimWandererFavor: WandererAction;
    claimWandererGift: WandererAction;
    startWandererPetDuel: WandererAction;
    startWandererCardDuel: WandererAction;
    chooseEpicOption: (wanderer: Wanderer, optionKey: string) => ActionResult;
    abandonEpic: WandererAction;
    claimEpic: WandererAction;
    advanceEpic: (auto?: boolean) => ActionResult;
    fightEpicBoss: WandererAction;
    claimWandererQuest: WandererAction;
    abandonWandererQuest: WandererAction;
    acceptWandererQuest: (wanderer: Wanderer, definition?: EmissaryQuestDef) => ActionResult;
    acceptEpic: (wanderer: Wanderer, questId: string) => ActionResult;
    handleStoryReckoningAbandon: WandererAction;
}>;

function memoryLine(character: Character, wanderer: Wanderer): string | null {
    const met = character.wandererMemories?.[wanderer.archetype] ?? 0;
    if (wanderer.verb === "petDuel") return met >= 1 ? "You recognize the stance from an earlier encounter." : null;
    if (met >= 3) return "You've dealt with several wanderers who do this kind of work.";
    if (met >= 1) return "You've met this kind of wanderer before.";
    return null;
}

/**
 * Presentation-only body of the WorldMap wanderer interaction.
 *
 * WorldMap owns the portal, backdrop policy, cooldowns, async services,
 * authority checks, combat launches, and character mutations.
 */
export function WorldWandererDialog(props:WorldWandererDialogProps) {
    const {
        wandererDialog,
        character,
        now,
        emissaryDayBucket,
        atWar,
        legacyTrial,
        sageOffer,
        sageLegacy,
        closeWandererDialog,
        dismissWandererDialog,
        startWandererAttack,
        fleeWanderer,
        startPatrolFight,
        chooseEpicOption,
        abandonEpic,
        claimEpic,
        advanceEpic,
        fightEpicBoss,
        claimWandererQuest,
        abandonWandererQuest,
        acceptWandererQuest,
        acceptEpic,
        handleStoryReckoningAbandon,
    }=props;
    const {w,busy,msg,nemesis,standingLine,peace}=wandererDialog;
    const actionButton=(label:string,run:WandererAction,style?:CSSProperties,waitLabel=true)=><button disabled={busy} onClick={()=>run(w)} style={style}>{busy&&waitLabel?'…':label}</button>;
    const leaveButton=<button onClick={closeWandererDialog}>Leave</button>;
    const abandonEpicButton=<button onClick={() => abandonEpic(w)} style={mutedAction}>Abandon</button>;
    const abandonQuestButton=actionButton('Abandon',abandonWandererQuest,mutedAction,false);
    const claimQuestButton=actionButton('Claim reward',claimWandererQuest);
    const gained=(metric:keyof Character,baseline:number)=>Math.max(0,((character[metric] as number|undefined)??0)-baseline);
    const ordinary=ordinaryWandererActions(props);
    const post = epicAtPost(w.id);
    const remembered = memoryLine(character, w);
    const toll = offersBanditToll(wandererDialog);
    const gang = !msg && !nemesis && !wandererDialog.ambush && w.verb === "attack"
        && w.archetype === "bandit" && banditAmbushReady(character.robberStreak);

    return (
        <div className="card world-wanderer-dialog" style={{ "--wanderer-tint": w.tellTint, maxWidth: 360, width: "88%", maxHeight: "88dvh", overflowY: "auto", textAlign: "center", padding: 16 } as CSSProperties} onClick={(event) => event.stopPropagation()}>
            {w.id === "epic-journal" ? <GameArtIcon kind="scroll" size={40} /> : w.roadBeastArt
                ? <RoadBeastPreview key={w.roadBeastArt.speciesId} speciesId={w.roadBeastArt.speciesId} name={w.name} portraitUrl={w.avatarImage} />
                : <img className="world-wanderer-portrait" src={w.avatarImage || wandererAvatar(w.avatarKey)} alt={w.name} />}
            <h3 style={{ margin: "0 0 2px" }}>{w.name}</h3>
            {!gang && wandererDialog.encounter && <EncounterDifficultyBadge encounter={wandererDialog.encounter} showTell />}
            <p style={{ fontSize: ".75rem", color: mutedTextColor, margin: noteMargin }}>{gang ? "Bandit ambush · 4 fights" : nemesis ? <><GameArtIcon kind="attack" size={15} /> Your rival · Lv {Math.min(100, character.level + (character.wandererNemesis?.tier ?? 1))}</> : w.verb === "trackerTrail" ? "On the trail" : w.id === "epic-journal" ? "Epic quest" : post ? "Field contact" : `${wandererKindLabel(w)} · Lv ${w.level}`}</p>
            <p style={{ fontStyle: "italic", margin: "0 0 14px" }}>{msg ?? w.greeting}</p>
            {gang && <p style={{ fontSize: ".84rem", color: "var(--sj-gold-bright)", margin: "0 0 14px" }}>
                If you fight, you face three Road Bandits in a row, then the Bandit Warlord.
            </p>}
            {!msg && remembered && <p style={{ fontSize: ".72rem", color: "var(--green-300)", margin: "-8px 0 12px", fontStyle: "italic" }}>{remembered}</p>}
            {!msg && standingLine && <p style={{ fontStyle: "italic", fontSize: ".8rem", color: peace ? "var(--green-300)" : "var(--slate-300)", margin: "-6px 0 14px" }}>{standingLine}</p>}
            {!msg && wandererForcesChoice(w) ? (
                peace ? (
                    <div style={choiceRow}>
                        <button onClick={dismissWandererDialog}>Pass in peace</button>
                        <button onClick={() => startWandererAttack(w, false)} style={mutedAction}>Fight anyway</button>
                    </div>
                ) : (
                    <>
                        {/* A hostile that has caught you is fought or fled, and the
                            flee price is shown before the choice, never after. */}
                        <p style={{ fontSize: smallTextSize, color: mutedTextColor, margin: "-6px 0 12px" }}>{toll ? `Pay ${BANDIT_TOLL_RYO} ryo to pass without fighting. You will not lose HP.` : roadFleePriceLine(character)}</p>
                        {wandererDialog.choiceError && <p role="alert" style={{ fontSize: ".76rem", color: "var(--red-300)", margin: "-6px 0 12px" }}>{wandererDialog.choiceError}</p>}
                        <div style={choiceRow}>
                            <button disabled={busy} onClick={() => w.verb === "patrol" ? startPatrolFight(w) : startWandererAttack(w, !!nemesis)}>Fight</button>
                            <button disabled={busy} onClick={() => fleeWanderer(w)}>{toll ? `Pay ${BANDIT_TOLL_RYO} ryo` : 'Flee'}</button>
                        </div>
                    </>
                )
            ) : !msg && ordinary ? (
                <div style={wrappingChoiceRow}>
                    {ordinary.map((item,index)=><button key={index} disabled={item.disabled} onClick={item.run} style={item.muted?mutedAction:undefined}>{item.label}</button>)}
                </div>
            ) : !msg && w.archetype === "wanderingSage" ? <>
                {/* The sage has two topics: the coast's first quest, and his Legacy offer when it waits here too. */}
                {sageOffer}
                <div style={choiceRow}>{sageLegacy && <button onClick={sageLegacy}>Ask about your Legacy</button>}{leaveButton}</div>
            </> : !msg && w.verb === "quest" ? <>
                {w.id === PET_MENTOR_WANDERER_ID && props.studyTomoe && <button disabled={busy} style={{ marginBottom: 10 }} onClick={props.studyTomoe}>
                    {fieldLessonFor(character) ? "Study with Tomoe" : "Review the field guide"}
                </button>}
                {(() => {
                const epic = character.activeQuestbook;
                if (post && epic?.id !== post.id && !canOfferEpic(post, character, atWar, now)) return <div style={choiceRow}>{leaveButton}</div>;
                if (epic && (post || w.id === "epic-journal")) {
                    const entry = questbookEntry(epic.id);
                    const stage = questbookStage(epic.id, epic.stage);
                    if (entry && stage) {
                        const got = questbookStageProgress(character, epic, stage);
                        const done = !stage.choice && got >= stage.count;
                        const isFinal = epic.stage >= entry.stages.length - 1;
                        const bossArena = !!stage.bossId && stage.metric === "totalAiKills";
                        const bossName = stage.bossId ? (QUEST_BOSSES[stage.bossId]?.name ?? "the foe") : "the foe";
                        const rivalTier = character.wandererNemesis?.tier ?? 0;
                        const scalesRivalry = !!(stage.bossId && QUEST_BOSSES[stage.bossId]?.scalesWithRivalry && rivalTier > 0);
                        return (
                            <>
                                <p style={{ fontSize: ".82rem", margin: "0 0 2px", fontWeight: 700, color: "var(--sj-gold-bright)" }}><GameArtIcon kind="scroll" size={16} /> {entry.title}</p>
                                <p style={{ fontSize: ".7rem", color: mutedTextColor, margin: "0 0 6px" }}>Stage {epic.stage + 1} of {entry.stages.length}</p>
                                <p style={{ fontSize: ".8rem", margin: "0 0 8px" }}>{questbookStageText(stage, epic.choices)}</p>
                                {stage.timer && (epic.deadline
                                    ? <EpicBellCountdown deadline={epic.deadline} now={now} busy={busy}
                                        restart={done ? undefined : () => advanceEpic(false)} />
                                    : !done && actionButton("Start timer", () => advanceEpic(false)))}
                                {stage.choice ? (
                                    <>
                                        <p style={questHint}>{stage.choice.prompt}</p>
                                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                            {stage.choice.options.map(opt => (
                                                <button key={opt.key} disabled={busy} onClick={() => chooseEpicOption(w, opt.key)} style={{ textAlign: "left", lineHeight: 1.3 }}>
                                                    <strong>{opt.label}</strong><br /><span style={{ fontSize: ".72rem", opacity: 0.85 }}>{opt.blurb}</span>
                                                </button>
                                            ))}
                                            {abandonEpicButton}
                                            {leaveButton}
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        {scalesRivalry && <p style={{ fontSize: ".75rem", color: "var(--red-300)", margin: "0 0 8px", fontWeight: 600 }}><GameArtIcon kind="attack" size={15} /> He has beaten you {rivalTier}×, and each win has made him stronger{rivalTier >= 4 ? ". He has risen in rank" : ""}.</p>}
                                        <p style={{ fontSize: smallTextSize, color: mutedTextColor, margin: noteMargin }}>Progress: {Math.min(got, stage.count)} / {stage.count} {metricLabel(stage.metric)}</p>
                                        <div style={wrappingChoiceRow}>
                                            {done && isFinal ? (
                                                actionButton('Claim reward',claimEpic)
                                            ) : done ? (
                                                actionButton('Continue',()=>advanceEpic(false))
                                            ) : bossArena ? (
                                                <button onClick={() => fightEpicBoss(w)}><GameArtIcon kind="attack" size={17} /> Fight {bossName}</button>
                                            ) : null}
                                            {abandonEpicButton}
                                            {leaveButton}
                                        </div>
                                    </>
                                )}
                            </>
                        );
                    }
                }
                const active = character.activeWandererQuest;
                if (active) {
                    const metric = emissaryQuestById(active.id)?.metric ?? questMetricForId(active.id);
                    const got = gained(metric,active.baseline);
                    const done = got >= active.target;
                    return done ? (
                        <div style={choiceRow}>
                            {claimQuestButton}
                            {abandonQuestButton}
                            {leaveButton}
                        </div>
                    ) : (
                        <>
                            <p style={shortNote}>Progress: {Math.min(got, active.target)} / {active.target} {EMISSARY_METRIC_LABELS[metric]}</p>
                            {actionButton('Abandon',abandonWandererQuest,{...mutedAction,marginRight:8},false)}
                            {leaveButton}
                        </>
                    );
                }
                if (epic) return <><p style={shortNote}>Open your epic journal in Sector Info to continue your quest.</p>{leaveButton}</>;
                if (post) return <>
                    <p style={shortNote}><strong>{post.title}</strong></p>
                    <p style={questHint}>{post.stages[0].text}</p>
                    <div style={wrappingChoiceRow}>
                        {actionButton('Begin epic', w => acceptEpic(w, post.id))}
                        {leaveButton}
                    </div>
                </>;
                const def = questForWanderer(w, lockedQuestMetrics(character));
                return <>
                    <p style={shortNote}>Task: {def.label}</p>
                    <div style={wrappingChoiceRow}>{actionButton('Accept task', acceptWandererQuest)}{leaveButton}</div>
                </>;
            })()}</> : !msg && w.verb === "legacyQuest" ? (() => {
                const em = EMISSARY_BY_SLUG.get(w.archetype as EmissarySlug);
                if (!em) return leaveButton;
                const active = character.activeWandererQuest;
                const activeDef = active ? emissaryQuestById(active.id) : null;
                const got = active ? gained(activeDef?.metric??questMetricForId(active.id),active.baseline) : 0;
                return (
                    <>
                        <p style={questHint}>{emissaryLoreLine(em, emissaryDayBucket)}</p>
                        {active ? (
                            got >= active.target ? (
                                <div style={choiceRow}>
                                    {claimQuestButton}
                                    {abandonQuestButton}
                                </div>
                            ) : (
                                <>
                                    <p style={{ fontSize: compactTextSize, margin: "0 0 8px" }}>Your errand: {Math.min(got, active.target)} / {active.target} {EMISSARY_METRIC_LABELS[activeDef?.metric ?? questMetricForId(active.id)]}</p>
                                    {actionButton('Abandon errand',abandonWandererQuest,mutedAction,false)}
                                </>
                            )
                        ) : (
                            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                {/* Emissary errands share the wanderer-quest metric union, so they
                                    need the same locked-objective filter. */}
                                {(em.quests.filter(q => !lockedQuestMetrics(character).includes(q.metric)) as typeof em.quests).map(q => (
                                    <button key={q.id} disabled={busy} onClick={() => acceptWandererQuest(w, q)} style={{ textAlign: "left", fontSize: compactTextSize }}>
                                        {q.label}
                                    </button>
                                ))}
                                {em.quests.every(q => lockedQuestMetrics(character).includes(q.metric)) && (
                                    <p style={{ fontSize: compactTextSize, color: mutedTextColor, margin: 0 }}>Their errands require activities you have not unlocked yet. Check back after unlocking more activities.</p>
                                )}
                            </div>
                        )}
                        {legacyTrial}
                        {!character.legacy && character.level >= 50 && (
                            <p style={{ fontSize: ".72rem", color: mutedTextColor, margin: "8px 0 0", fontStyle: "italic" }}>
                                “The Sage can offer what I cannot. He will find you. When he does, listen carefully.”
                            </p>
                        )}
                        <div style={{ marginTop: 10 }}>
                            {leaveButton}
                        </div>
                    </>
                );
            })() : msg && isStoryReckoningId(w.id) && character.activeStoryReckoning?.id === w.id ? (
                <div style={wrappingChoiceRow}>
                    {actionButton('Abandon reckoning',handleStoryReckoningAbandon,mutedAction)}
                    {leaveButton}
                </div>
            ) : (
                <button onClick={closeWandererDialog}>{msg ? "Close" : "Leave"}</button>
            )}
        </div>
    );
}
