import { duelImpactTime, playGameSfx, playSynthSfx, prepareDuelAction, usesNativeDuelAudio, type GameSfxCue } from "./game-audio";
import { petGrowlSamples, stepSamples, RATE, type StepGround } from "./pet-voice";
import { showdownCastRelease, type ShowdownAttackRhythm } from "./pet-showdown-choreography";
import type { ShowdownEvent } from "../../../shared/pet-showdown-contract";
import { petArenaStyle, type PetArenaStyle } from "./pet-arena-style";
import { petElementSound, petImpactGain, petStrikeSound } from "./pet-combat-sounds";
import type { ArenaDirection } from "./arena-direction";

type Strike = Extract<ShowdownEvent, { t: "action" }>;
type Later = (fn: () => void, ms: number) => void;

function canGrowl(style: PetArenaStyle) {
    return style.presence > 0 && (style.strike === "bite" || style.strike === "pounce");
}

export function arenaCall(id: string, rarity: string, victory: boolean) {
    const style = petArenaStyle(id);
    if (!style) return;
    if (victory && style.flight) playGameSfx("arena-wing", { gain: .59 });
    if (canGrowl(style)) {
        playSynthSfx("stalk:" + id + rarity, RATE, () => petGrowlSamples(id, rarity), { gain: victory ? .105 : .055 });
    }
}

// The cue belongs to the gesture. The spell's material is heard on the
// struck side only once it connects, including in reduced motion.
function release(direction: ArenaDirection, event: Strike): GameSfxCue {
    const { style } = direction;
    if (["mark", "slow", "movelock", "debuff"].includes(event.moveKind)) return "duel-vanish";
    if (style.flight) return "arena-wing";
    const jaws = style.strike === "bite" || style.strike === "coil";
    if (jaws && /\b(?:Bite|Crunch|Fang|Snap|Maw|Devour)\b/.test(event.moveName)) return "arena-bite";
    if (canGrowl(style) && (event.moveName === "Tempest Roar" || (event.super && style.presence >= 2))) return "arena-snarl";
    if (/\b(?:Lance|Lash|Rake|Slash|Blade|Claw|Bolt)\b/.test(event.moveName)
        || ["claws", "crescent", "lance", "brush"].includes(style.stroke)) return "duel-strike";
    return "duel-vanish";
}

// Native players can finish before their end event reaches the page.
// Each cast replaces the previous release, and a landing replaces its
// own charge. Keep the contact and its elemental layer independent.
function nativeChannel(name: "arena-signature" | "arena-release") {
    return usesNativeDuelAudio() ? name : undefined;
}

/** A null clock prepares the following confirmed action silently. Only
 * the active action can schedule sounds on the playback clock. */
export function playArenaMove(direction: ArenaDirection, event: Strike, rhythm: ShowdownAttackRhythm,
    stage: string, duration: number, later: Later | null) {
    // Reuse the actual hit selection so a dodge never prepares a landing.
    const prepare = prepareDuelAction(event, !later);
    if (!later && !prepare) return;
    if (prepare) playArenaHit(event, event.targets.some(t => t.ko && t.id !== event.actorId), direction.style, undefined, prepare);
    if (event.delivery === "self" || direction.mending || event.moveKind === "cover") return;
    const { style } = direction;
    const { flight, strike, presence, heavy } = style;
    const pan = event.actorSide === "enemy" ? .31 : -.31;
    const pace = presence === 0 ? 1.13 : heavy ? .88 : 1.11 - .077 * presence;
    const melee = event.delivery === "melee";
    const launch = melee ? rhythm.dashStart : showdownCastRelease(rhythm);
    const beat = (at: number, cue: GameSfxCue, gain: number, rate = pace) => {
        prepare?.(cue);
        later?.(() => playGameSfx(cue, {
            gain, playbackRate: rate, pan, channel: nativeChannel(cue === "arena-draw" ? "arena-signature" : "arena-release"),
        }), at * duration);
    };
    if (event.super) {
        const rate = duration < 4000 ? 1.15 : heavy ? .88 : 1;
        beat(Math.max(0, launch - 765 / rate / duration), "arena-draw", .66, rate);
    }
    if (!melee) {
        const cue = release(direction, event);
        beat(launch, cue, cue === "arena-snarl" || cue === "arena-wing" ? .83 : event.super ? .56 : .45);
        return;
    }
    if (flight) return beat(launch, "arena-wing", .9);
    if (strike === "lash" || strike === "coil") return beat(launch, "duel-strike", .56);
    if (strike === "swim") return beat(launch, "duel-vanish", .46);
    if (!later || duration < 1840) return;
    const ground: StepGround = stage === "storm" || stage === "cascade" ? "wet"
        : stage === "grove" ? "grass" : stage === "frost" ? "snow" : stage === "wisteria" ? "wood"
        : stage === "sunscar" ? "earth" : "stone";
    const step = (at: number, gain: number) => {
        later(() => playSynthSfx("step:" + ground, RATE, () => stepSamples(ground), {
            gain: gain * (heavy ? .085 : .052), playbackRate: pace,
        }), at * duration);
    };
    step(launch, 1);
    if (heavy) step((launch + rhythm.contact) / 2, .88);
    step(rhythm.recoverEnd - .047, .72);
}

/** One resolved contact per action. A blocked primary can still have
 * unblocked splash. Drain and other secondary riders never sound twice. */
export function playArenaHit(event: Strike, kill: boolean, style?: PetArenaStyle, fadeBy?: number,
    emit: typeof playGameSfx = playGameSfx) {
    const { moveKind: kind, targets, element, moveName } = event;
    const pan = event.actorSide === "enemy" ? -.31 : .31;
    const hit = targets.find(t => t.damage > 0 && !t.guarded && !t.coveredBy);
    if (!hit) {
        if (kind === "rest" || !targets.length) return;
        const aid = (kind === "heal" || kind === "cleanse") && targets.some(t => t.heal > 0 || t.applied === "cleanse");
        if (kind === "buff" && moveName === "Oni Rage Howl" && style?.strike === "bite"
            && targets.some(t => t.id === event.actorId && t.applied === "buff")) {
            emit("arena-snarl", { gain: .74, playbackRate: .86, pan: -pan, fadeBy });
        } else if (aid) emit("arena-restore", { gain: .86, pan: -pan, fadeBy });
        else if (targets.some(t => t.applied !== "failed" && (t.guarded || t.coveredBy
            || !t.applied || ["guard", "cover", "shield", "protect"].includes(t.applied)))) {
            emit("arena-brace", { gain: .82, pan: event.delivery === "self" ? -pan : pan, fadeBy });
        }
        return;
    }
    const material = petElementSound(element, moveName, kind);
    if (event.super) {
        const startAt = element === "None" ? undefined : duelImpactTime();
        emit("arena-land", { gain: .73, playbackRate: element === "Wind" ? 1.09 : .91, pan: pan * .5,
            fadeBy, startAt, channel: nativeChannel("arena-signature") });
        if (element !== "None") emit(material, { gain: .94, playbackRate: .91, pan, fadeBy, startAt });
        return;
    }
    const physical = event.delivery === "melee";
    const seal = kind === "mark" || kind === "slow" || kind === "movelock" || kind === "debuff";
    // A shackle or bind closes with its element at the lower status level.
    // A mark or stat break has no physical material to break on contact.
    const cue = physical ? petStrikeSound(style) : kind === "mark" || kind === "debuff" ? "impact-light" : material;
    const strong = kill || event.weight === "heavy" || physical && style?.heavy;
    const gain = seal ? .45 : strong ? .86 : cue === "impact-light" ? .57 : .73;
    emit(cue, { gain: petImpactGain(cue, gain), playbackRate: strong ? .91 : style?.presence === 0 ? 1.12 : 1,
        pan, nativeFallback: true, fadeBy });
}
