import type { ChronicleActionIntent, ChronicleMatch, ChronicleSideKey } from "../../shared/chronicle-duel.js";

const flip = (seat: ChronicleSideKey): ChronicleSideKey => seat === "p1" ? "p2" : "p1";

export function swapChronicleTarget(intent: ChronicleActionIntent): ChronicleActionIntent {
  return intent.targetSide ? { ...intent, targetSide: flip(intent.targetSide) } : intent;
}

/** Let the p2 Keeper play p1. Relabel only seat fields, never names, card IDs or log text. */
export function swapChronicleSeats(state: ChronicleMatch): ChronicleMatch {
  const next = structuredClone(state);
  [next.p1, next.p2] = [next.p2, next.p1];
  next.activePlayer = flip(next.activePlayer);
  next.firstPlayer = flip(next.firstPlayer);
  if (next.winner && next.winner !== "draw") next.winner = flip(next.winner);

  // A protective counter suspends the original attack inside its own window.
  // Both a pass and a successful counter must resume it from the same seat.
  for (let window = next.responseWindow; window; window = window.pendingTrap?.window ?? null) {
    window.responder = flip(window.responder);
    const action = window.pendingAction;
    action.actor = flip(action.actor);
    if (action.targetSide) action.targetSide = flip(action.targetSide);
  }
  if (next.activeField) next.activeField.owner = flip(next.activeField.owner);
  for (const side of [next.p1, next.p2]) {
    for (const monster of side.monsterZones) if (monster) monster.owner = flip(monster.owner);
    for (const zone of side.magicTrapZones) if (zone) zone.owner = flip(zone.owner);
  }
  for (const event of next.events ?? []) {
    if (event.actor) event.actor = flip(event.actor);
    if (event.side) event.side = flip(event.side);
    if (event.targetSide) event.targetSide = flip(event.targetSide);
    if (event.winner && event.winner !== "draw") event.winner = flip(event.winner);
    if (event.intercept) event.intercept.owner = flip(event.intercept.owner);
    for (const zone of event.affectedZones ?? []) zone.side = flip(zone.side);
  }
  if (next.afkStrikes) {
    const strikes = next.afkStrikes;
    next.afkStrikes = {};
    if ("p1" in strikes) next.afkStrikes.p2 = strikes.p1;
    if ("p2" in strikes) next.afkStrikes.p1 = strikes.p2;
  }
  return next;
}
