import { playGameSfx, primeGameAudio, type GameSfxCue } from "./game-audio";
import { isAudioMuted } from "./pet-music";
import { chronicleElement } from "./chronicle-techniques";
import { getChronicleCard } from "./chronicle-duel";
import { shatterStyle } from "./chronicle-shatter";
import { elementVoice, summonVoice } from "./chronicle-sfx";
import type { ChronicleBeat } from "./chronicle-presentation";
import type { ChronicleArrival } from "./chronicle-effects";

type Side = "p1" | "p2";
export type Sound = { cue: GameSfxCue; delay: number; gain: number; playbackRate: number; pan: number; response?: boolean };
function hit(cue: GameSfxCue, delay = 0, gain = 1, playbackRate = 1, pan = 0): Sound {
  return { cue, delay, gain, playbackRate, pan };
}

function battleDamage(beat: ChronicleBeat, viewer: Side) {
  const damage = beat.events.find(e => e.kind === "damage" && e.amount);
  if (damage?.amount && (damage.amount >= 1000 || beat.winner)) {
    const size = Math.min(1, damage.amount / 3000);
    return hit("duel-strike", 0, .43 + .45 * size, 1.1 - .22 * size, damage.side === viewer ? .26 : -.26);
  }
}

// All card handling is silent. Use a single sound for the most important
// public change. Keep layered accents to one gesture per result.
function outcome(beat: ChronicleBeat, viewer: Side): Sound[] {
  if (beat.pending) return [];
  const { card, event, events, source, gesture } = beat;
  const own = source?.actor === viewer ? .2 : -.2;
  const broken = events.filter(e => e.kind === "card-destroyed");
  const healed = events.find(e => e.kind === "healing" && e.amount)?.amount ?? 0;
  const zones = event.affectedZones ?? [];
  const sweep = broken.length > 1;
  const lost = !sweep && broken[0]?.cardId ? getChronicleCard(broken[0].cardId) : undefined;
  const shards = lost?.cardClass === "monster" ? shatterStyle(lost.element) : undefined;
  const rate = shards?.element === "Earth" ? .89 : shards?.element === "Lightning" ? 1.12
    : shards?.element === "Fire" ? .96 : shards?.element === "Wind" ? 1.06 : 1.02;
  // The mastered fracture peaks 67 ms into the sample. Put that peak
  // on separation. Keep one common accent for a row of mixed elements.
  const crack = shards && !healed ? Math.round(1000 * shards.split - 67 / rate) : 0;
  const arrival = beat.arrivals?.length === 1 ? beat.arrivals[0] : undefined;
  const hasEntrance = arrival && summonScore(arrival.card, arrival.side === viewer)?.reveal.length;
  const element = card && summonVoice({ id: card.id, element: chronicleElement(card) });
  const notes: Sound[] = [];
  // A resolved Snare can precede the actual blow. Sound the intervention
  // once, then reserve the harder transient for a real battle result.
  if (beat.followThrough && card?.cardClass === "trap" && !sweep && !healed) {
    const kind = card.effect.kind;
    const reaction = gesture === "redirect" ? hit("duel-vanish", 0, .51, 1.09, own)
      : card.id === "chronicle-wall-of-smoke" ? hit("duel-vanish", 0, .49, .98, -own)
      : element === "duel-lightning" ? hit(element, 0, .55, 1.08, -own)
      : element === "duel-water" ? hit(element, 0, .46, 1.1, own)
      : element === "duel-earth" ? hit(element, 0, .46, 1.06, own)
      : kind === "borrowAttackerDefense" ? hit("duel-ward", 0, .48, 1.05, own) : undefined;
    if (reaction && !hasEntrance) notes.push({ ...reaction, response: true });
    if (broken.length) notes.push(hit("duel-fracture", crack, .75, rate, broken[0].side === viewer ? .22 : -.22));
    else {
      const strike = battleDamage(beat, viewer);
      if (strike) notes.push(strike);
    }
    return notes;
  }
  if (broken.length || beat.fieldChange === "FIELD CLEARED") {
    const pan = broken.length && broken[0].side === viewer ? .22 : -.22;
    // Count confirmed losses. A sweep can hit just one card, or none.
    const depth = Math.min(1, broken.length / 4);
    const heavy = beat.tone === "strike" && card?.cardClass === "monster" && card.attack >= 3000;
    const accent = !healed && (gesture || heavy) && element;
    const texture = !healed && !accent && shards && elementVoice(shards.element);
    if (accent) notes.push(hit(accent, 0, sweep ? .83 : heavy ? .57 : .67, sweep ? .96 : heavy ? 1.02 : 1.07, pan * .5));
    else if (texture) {
      // The longer wash needs less level than the short electric snap.
      const body = texture === "duel-water" ? .43 : texture === "duel-lightning" ? .62 : .57;
      notes.push(hit(texture, 0, body, 1.12, pan * .64));
    } else if (sweep && !healed) notes.push(hit("duel-collapse", 0, .72 + depth * .24, 1.04 - depth * .13));
    const field = beat.fieldChange === "FIELD CLEARED";
    // Keep the brittle transient behind the elemental body. A back-row
    // sweep sounds lighter than a line of standing Monsters breaking.
    const paper = gesture && card && card.cardClass !== "monster" && /MagicTrap/.test(card.effect.kind);
    const gain = accent ? (paper ? .36 : .49) : texture ? .51 : notes.length ? .63 : field || paper ? .62 : .81;
    notes.push(hit("duel-fracture", crack || (notes.length ? (sweep ? 78 : 54) : 0), gain,
      paper ? 1.1 : sweep ? 1 - depth * .08 : field ? 1.1 : rate, pan));
  }
  if (healed) {
    notes.push(hit("duel-renew", broken.length ? 220 : 0, .72 + healed / 3300, 1.13 - healed / 6000, own));
  }
  if (notes.length || hasEntrance) return notes;
  if (card?.cardClass === "magic" && beat.tone === "jutsu") {
    const fx = card.effect;
    if (beat.fieldChange === "FIELD ACTIVE") {
      if (element) return [hit(element, 0, .68, 1.06)];
    }
    if (beat.recovered) return [hit("duel-vanish", 0, .56, 1.13, own)];
    if (gesture === "revive" && beat.arrivals?.length) return [hit("duel-vanish", 0, .73, .89, own)];
    if (gesture === "split" && beat.arrivals?.length) return [hit("duel-wind", 0, .62, 1.12)];
    if (gesture === "empower" && zones.some(z => z.change === "stats")) {
      if (card.id === "chronicle-tideguard-mantle") return [hit("duel-water", 0, .43, 1.13, own)];
      if (card.id === "chronicle-iron-root-stance" || card.id === "chronicle-guard-stance")
        return [hit("duel-earth", 0, .54, 1.08, own)];
      if (fx.kind === "battleShieldEquip") return [hit("duel-ward", 0, .66, .91, own)];
      if (fx.kind === "modifyAttackAndDefense" || card.id === "chronicle-foxfire-feint")
        return [hit("duel-fire", 0, .5, 1.12, own)];
      if (card.id === "chronicle-stormforged-senbon")
        return [hit("duel-lightning", 0, .53, 1.1, own)];
      if ((fx.amount ?? 0) >= 500) return [hit(fx.kind === "modifyDefenseUntilEndTurn" ? "duel-ward" : "duel-wind", 0, .55, 1.08, own)];
    }
    // Called Monsters provide their own entrance. Don't play a hit for
    // the cost, or a separate swish for each card drawn or discarded.
  }
  const returned = zones.find(z => z.change === "returned");
  const pace = element === "duel-wind" || element === "duel-lightning" ? 1.1
    : element === "duel-earth" || element === "duel-water" ? .89 : .96;
  if (returned) return [hit("duel-vanish", 0, .75, pace, returned.side === viewer ? .28 : -.28)];
  if (beat.tone === "jutsu") return [];
  if (gesture === "reflect" && events.some(e => e.kind === "damage" && e.amount))
    return [hit("duel-lightning", 0, .66, 1.06, -own)];
  if (gesture === "counter" && beat.answered && card?.cardClass === "trap") {
    // The seal and its own element close together. Never play the denied
    // spell or turn a paid cost into a separate hit or discard sound.
    if (element) return [hit(element, 0, .25, element === "duel-water" ? 1.14 : 1.11, own),
      hit("duel-ward", 0, .29, pace, own)];
    if (events.some(e => e.kind === "damage" && e.side === source?.actor && e.amount))
      return [hit("duel-ward", 0, .59, .85, own)];
    const fx = card.effect;
    if (source?.actor && beat.discards?.[source.actor])
      return [hit("duel-ward", 0, .46, fx.requiresMagicMonsterTarget ? .97 : 1.06, own)];
    const rate = fx.requiresMagicType === "field" ? .88 : fx.requiresMagicType === "equip" ? 1.01
      : fx.requiresMagicKind === "drawCards" ? 1.08 : fx.kind === "negateMonsterTargetingCard" ? .96 : .92;
    return [hit("duel-ward", 0, .5, rate, own)];
  }
  if (gesture === "smoke" && beat.answered)
    return [hit("duel-vanish", 0, .6, 1.09, own)];
  if ((gesture === "bind" || card?.id === "chronicle-palm-ward") && zones.some(z => z.change === "position"))
    return [hit("duel-ward", 0, .64, .86, -own)];
  const strike = battleDamage(beat, viewer);
  if (strike) return [strike];
  if (gesture === "redirect" && beat.answered) return [hit("duel-vanish", 0, .57, 1.1, own)];
  if (gesture === "weaken" && zones.some(z => (z.attackDelta ?? 0) < 0))
    return [hit("duel-earth", 0, card?.cardClass === "trap" && (card.effect.amount ?? 0) >= 500 ? .58 : .36, 1.08, -own)];
  return [];
}

export function beatScore(beat: ChronicleBeat, viewer: Side, lite = false) {
  if (beat.event.kind === "monster-set") return { cast: [], impact: [] };
  const impact = outcome(beat, viewer);
  const arrival = beat.arrivals?.length === 1 ? beat.arrivals[0] : undefined;
  if (lite && !beat.pending && !impact.length && arrival) {
    const voice = summonScore(arrival.card, arrival.side === viewer);
    if (voice) impact.push(...voice.reveal);
  }
  return { cast: [] as Sound[], impact };
}

// Reserve entrances for high rarities. The element carries the reveal.
// Only a mythic gets a second accent at touchdown.
export function summonScore(card: ChronicleArrival["card"], mine: boolean) {
  const cue = summonVoice(card);
  if (!cue) return;
  const pan = mine ? .21 : -.21;
  const rank = card.rarity === "mythic" ? 3 : card.rarity === "legendary" ? 2 : card.rarity === "epic" ? 1 : 0;
  // Keep loudness in a tight range. Size changes the pitch and duration
  // within a rarity band, without giving heavy defenders a tiny attack cue.
  const mass = Math.min(1, Math.max(card.attack, card.defense) / 3800);
  const weight = mass - .65;
  const reveal = rank ? [hit(cue, 0, .8 + .11 * rank + weight * .11,
    1.02 - .05 * rank - weight * .14, pan)] : [];
  const land = rank === 3 ? [hit("duel-strike", 0, .56, .87, pan)] : [];
  return { rise: [] as Sound[], reveal, land };
}

export function playScore(notes: Sound[], signal: AbortSignal) {
  if (!notes.length || signal.aborted || isAudioMuted()) return;
  for (const note of notes) playGameSfx(note.cue, { ...note, delayMs: note.delay, signal });
}

export function primeScore(notes: Sound[]) {
  if (notes.length) primeGameAudio([...new Set(notes.map(note => note.cue))]);
}
