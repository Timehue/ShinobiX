import { summonElement } from "./chronicle-clash";
import {
  playGameSfx,
  primeGameAudio,
  type GameSfxCue,
} from "./game-audio";
import { isAudioMuted, setAudioMuted } from "./pet-music";

export type ChronicleSfx =
  | "draw"
  | "summon"
  | "landing"
  | "set"
  | "activate"
  | "snare"
  | "guard"
  | "recall"
  | "heal"
  | "attack"
  | "destroy"
  | "victory"
  | "defeat"
  | "pack-tear"
  | "pack-pop"
  | "card-flip"
  | "reveal-rare"
  | "reveal-epic"
  | "reveal-legendary"
  | "reveal-mythic";

type Cue = { cue: GameSfxCue; gain?: number; playbackRate?: number };
// Absence is deliberate. Neither the card motion nor a pending intent
// predicts a result. Only exceptional pack reveals interrupt the quiet.
export const CHRONICLE_CUES: Partial<Record<ChronicleSfx, Cue>> = {
  guard: { cue: "duel-ward", gain: .79 },
  recall: { cue: "duel-vanish", gain: .78 },
  heal: { cue: "duel-renew" },
  destroy: { cue: "duel-fracture", gain: .72 },
  victory: { cue: "duel-flourish", gain: .9 },
  defeat: { cue: "duel-vanish", gain: .69, playbackRate: .86 },
  "reveal-legendary": { cue: "duel-ward", gain: .84, playbackRate: 1.12 },
  "reveal-mythic": { cue: "duel-flourish", gain: .81, playbackRate: 1.05 },
};

export function chronicleSfxMuted(): boolean {
  return isAudioMuted();
}

/** Compatibility entry point; Settings owns the single audio preference. */
export function setChronicleSfxMuted(next: boolean): void {
  setAudioMuted(next);
}

export function primeChronicleSfx(): void {
  if (isAudioMuted()) return;
  primeGameAudio([
    "duel-water", "duel-fire", "duel-wind", "duel-earth", "duel-lightning",
    "duel-fracture", "duel-collapse", "duel-renew", "duel-ward",
    "duel-vanish", "duel-strike", "duel-flourish",
  ]);
}

const elements: Record<string, GameSfxCue> = {
  Fire: "duel-fire", Earth: "duel-earth", Lightning: "duel-lightning",
  Wind: "duel-wind", Water: "duel-water",
};

export function elementVoice(element?: string) {
  return element && Object.hasOwn(elements, element) ? elements[element] : undefined;
}

export function summonVoice(card: { id: string; element?: string }) {
  return elementVoice(summonElement(card));
}

export function playChronicleSfx(kind: ChronicleSfx): void {
  if (isAudioMuted()) return;
  const main = CHRONICLE_CUES[kind];
  if (main) playGameSfx(main.cue, main);
}

/** Map a battle-log line to a cue. Order matters: a destruction line often
 * also names the attack that caused it. Bookkeeping lines remain silent. */
export function classifyChronicleLogLine(line: string): ChronicleSfx | null {
  // Older saves also drive their public banner from this cue.
  if (/\bsets a monster\b/i.test(line)) return null;
  if (/destroy/i.test(line)) return "destroy";
  if (/damage step|attacks directly/i.test(line)) return "attack";
  if (/summons/i.test(line)) return "summon";
  if (/sets a snare/i.test(line)) return "set";
  if (/activates|may respond/i.test(line)) return "activate";
  if (/draws? /i.test(line)) return "draw";
  return null;
}
