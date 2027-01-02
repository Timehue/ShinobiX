/* Server-owned Shinobi Chronicle Showdown AI session. */
import {
  CHRONICLE_AI_DIFFICULTY_DETAILS,
  CHRONICLE_FIXED_FALLBACK_DECK,
  CHRONICLE_RULES_VERSION,
  applyAction,
  createMatch,
  getChronicleCard,
  isChronicleToken,
  meetsSnareElementRequirement,
  monsterAttack,
  monsterDefense,
  previewChronicleBattle,
  chronicleAttacksBlocked,
  projectMatchForViewer,
  tributeCountForLevel,
  type ChronicleActionIntent,
  type ChronicleAiDifficulty,
  type ChronicleCard,
  type ChronicleElement,
  type ChronicleMatch,
  type ChronicleProjection,
  type ChronicleSideKey,
} from "../../shared/chronicle-duel.js";

export type AiMatchResult = "player" | "opponent" | "draw";

export interface AiMatchSession {
  matchId: string;
  playerName: string;
  createdAt: number;
  rulesVersion: typeof CHRONICLE_RULES_VERSION;
  difficulty: ChronicleAiDifficulty;
  state: ChronicleMatch;
  status: "active" | "done";
  winner?: AiMatchResult;
  settledAt?: number;
  settlementMode?: "standard" | "external";
  /** Present only for a Chronicle match admitted from the exact active
   * Dungeon run. A generic external-stakes duel never receives this binding. */
  dungeonRunToken?: string;
  dungeonAuthorityVersion?: number;
  /** "hold" for the Card duel an elemental Dungeon boss fight pauses into.
   * Absent for the guardian duel every run has always had. */
  dungeonProofSlot?: "hold";
  /** Present only for an Echoes of War campaign duel: sealed at ai-start
   * (after the floor-unlock check) and read by the settle path, so the client
   * can never pick its encounter, opponent deck or reward after the fact. */
  echoes?: { encounterId: string };
  /** Server-sealed Hollow Gate rift ambush. Only the matching run may redeem it.
   * `loanerDeck` marks a match fought with the lent starter deck (card-start.ts). */
  hollowGateCard?: { tokenDigest: string; nodeId: string; loanerDeck?: boolean };
  /** Server-sealed Catacombs mob card battle. Only that run's settle reads it (api/catacombs/_mob-fight.ts). */
  catacombsMob?: { runId: string; mobId: string };
  /** Display-only override for the AI deck's board name (campaign decks). */
  opponentDeckName?: string;
  /** Keeper's Path: the run and node this duel was sealed for at ai-start. */
  keeperRun?: { runId: string; nodeId: string };
  /** Hall Ladder: the bout this duel was sealed for at ai-start. */
  hallLadder?: { bout: number };
}

export type AiMatchProjection = ChronicleProjection & {
  matchId: string;
  aiDifficulty: ChronicleAiDifficulty;
  aiDeckName: string;
  winnerResult?: AiMatchResult;
  /** The Hall Ladder bout this duel was sealed for, if any. */
  hallLadderBout?: number;
};

/** Captures the committed player action and each individual AI reply so the
 *  client can present the board between moves with readable pacing. */
export type AiStepListener = (state: ChronicleMatch) => void;

/** Trim intermediate replay snapshots: the client ticker only needs the log
 *  tail per beat; the final session still carries the full projected log. */
const AI_STEP_LOG_LINES = 8;
export function captureAiStep(
  steps: ChronicleProjection[],
  state: ChronicleMatch,
): void {
  const projected = projectMatchForViewer(state, "p1");
  steps.push({ ...projected, log: projected.log.slice(-AI_STEP_LOG_LINES) });
}

function resultFor(state: ChronicleMatch): AiMatchResult | undefined {
  if (state.status !== "complete") return undefined;
  return state.winner === "p1"
    ? "player"
    : state.winner === "p2"
      ? "opponent"
      : "draw";
}

function syncTerminal(session: AiMatchSession): void {
  const winner = resultFor(session.state);
  if (!winner) return;
  session.status = "done";
  session.winner = winner;
}

function mediumAiDeck(): string[] {
  const deck = [...CHRONICLE_FIXED_FALLBACK_DECK];
  const replacements = ["tc-21", "tc-22", "tc-23", "tc-24"];
  for (let i = 0; i < replacements.length; i++) deck[i * 3] = replacements[i];
  deck[24] = "chronicle-hollow-breach";
  deck[32] = "chronicle-pitfall-tag-array";
  return deck;
}

const HARD_AI_DECK = Object.freeze([
  // Crimson Tempest: 16 no-Tribute Monsters, five one-Tribute threats and
  // three finishers. The Fire concentration supports Volcano and Fire Snares.
  //
  // Rebuilt 2026-10-14 (docs/chronicle-balance-pass-2026-10.md). When power
  // tier stopped following rarity (08-17), most of the old list moved to
  // Tribute Levels, and the deck quietly became 5 free bodies against 19
  // Tribute Monsters. It could rarely summon, and the starter deck beat "Hard"
  // 45% of the time. Restoring the old 19/3/2 curve overshot to 98%: a clean
  // curve alone crushes the starter, whose eight two-Tribute Monsters rarely
  // reach the field. Tuned against the Medium pilot, this list beats the
  // starter deck 85% of the time and a Shop-upgraded starter 49%. The curve is
  // pinned by _ai-engine.test.ts, so a future re-tier fails a test.
  "tc-92", "tc-92", "tc-92", // L4 Rare
  "tc-67", "tc-67", "tc-67", // L4 Common
  "tc-42", "tc-42", // L2 Epic, piercing
  "tc-08", "tc-08", // L2 FLIP: destroy their strongest
  "tc-13", "tc-13", // L4 FLIP: heal
  "tc-61", "tc-61", "tc-61", // L2 Common
  "tc-01", // L1 Training Dummy, Tribute fodder
  "tc-137", // L5 Legendary
  "tc-28", "tc-28", "tc-28", // L5 Rare, piercing
  "tc-83", // L5 Rare
  "tc-124", // L8 Legendary finisher
  "tc-50", // L7 Epic finisher, seals all Snares
  "tc-54", // L7 Common
  "chronicle-field-volcano", "chronicle-field-volcano",
  "chronicle-stacked-scrolls",
  "chronicle-soldier-pill",
  "chronicle-hollow-breach", "chronicle-hollow-breach",
  "chronicle-hundredfold-tempest",
  "chronicle-sealbreak-verdict",
  "chronicle-storm-shear",
  "chronicle-ringed-detonation",
  // Mirror-Shell Counter needs a face-up Water Monster since the balance pass,
  // so an all-Fire deck runs a Fire Snare in its slot.
  "chronicle-ashen-veil",
  "chronicle-returning-cylinder-seal",
  "chronicle-soldier-pill",
  "chronicle-smoke-bomb", "chronicle-smoke-bomb", "chronicle-smoke-bomb",
] as const);

export const CHRONICLE_AI_DECKS: Readonly<
  Record<ChronicleAiDifficulty, readonly string[]>
> = Object.freeze({
  easy: Object.freeze([...CHRONICLE_FIXED_FALLBACK_DECK]),
  medium: Object.freeze(mediumAiDeck()),
  hard: HARD_AI_DECK,
});

/** Return a copy so a live match can shuffle without mutating a template. */
export function generateAiServerDeck(
  difficulty: ChronicleAiDifficulty = "medium",
): string[] {
  return [...CHRONICLE_AI_DECKS[difficulty]];
}

export function createAiMatch(
  matchId: string,
  playerName: string,
  playerDeck: string[],
  difficulty: ChronicleAiDifficulty,
  now: number,
  random: () => number = Math.random,
  settlementMode: "standard" | "external" = "standard",
  onAiStep?: AiStepListener,
  opponent?: { name?: string; deck?: readonly string[]; deckName?: string },
  /** Adjust the fresh match before the AI's first decision (Keeper's Path boons). */
  prepare?: (state: ChronicleMatch) => void,
): AiMatchSession {
  const session: AiMatchSession = {
    matchId,
    playerName,
    createdAt: now,
    rulesVersion: CHRONICLE_RULES_VERSION,
    difficulty,
    state: createMatch(
      playerName,
      playerDeck,
      opponent?.name ?? "Chronicle Keeper",
      opponent?.deck ? [...opponent.deck] : generateAiServerDeck(difficulty),
      random,
      now,
    ),
    status: "active",
    settlementMode,
    ...(opponent?.deckName ? { opponentDeckName: opponent.deckName } : {}),
  };
  prepare?.(session.state);
  advanceAi(session, now, onAiStep);
  return session;
}

function controlsFaceUpElement(
  state: ChronicleMatch,
  sideKey: ChronicleSideKey,
  element: ChronicleElement,
): boolean {
  return state[sideKey].monsterZones.some((monster) =>
    meetsSnareElementRequirement(monster, element),
  );
}

function canSupportTrapRequirement(
  state: ChronicleMatch,
  sideKey: ChronicleSideKey,
  element: ChronicleElement | undefined,
): boolean {
  if (!element || controlsFaceUpElement(state, sideKey, element)) return true;
  return state[sideKey].hand.some((id) => {
    const card = getChronicleCard(id);
    return card?.cardClass === "monster" && card.element === element;
  });
}

function trapResponsePriority(
  state: ChronicleMatch,
  responder: ChronicleSideKey,
  zoneIndex: number,
): number {
  const cardId = state[responder].magicTrapZones[zoneIndex]?.cardId ?? "";
  const card = getChronicleCard(cardId);
  if (card?.cardClass !== "trap") return 0;
  const window = state.responseWindow;
  const attacker =
    window?.trigger === "onAttackDeclared"
      ? state[window.pendingAction.actor].monsterZones[
          Number(window.pendingAction.attackerZoneIndex)
        ]
      : null;
  const incomingAttack = attacker
    ? monsterAttack(attacker, state.activeField, state)
    : 0;
  if (card.effect.kind === "destroyAttackerAndDamageBoth") {
    if (incomingAttack >= state[responder].lifePoints)
      return incomingAttack >= state[window?.pendingAction.actor ?? "p1"].lifePoints
        ? 2
        : -10;
    return 6;
  }
  if (card.effect.kind === "negateAttackAndInflictDamage") return 7;
  if (card.effect.kind === "endBattlePhase") return 9;
  if (card.effect.kind === "summonDefenderFromHand") return 8;
  if (card.effect.kind === "destroyAllAttackPositionMonsters")
    return (
      6 +
      state[window?.pendingAction.actor ?? "p1"].monsterZones.filter(
        (monster) => monster?.faceUp && monster.position === "attack",
      ).length
    );
  if (card.effect.kind === "destroyAllMonsters") {
    const actor = window?.pendingAction.actor ?? otherSide(responder);
    const opposingCount = state[actor].monsterZones.filter(Boolean).length + 1;
    const ownCount = state[responder].monsterZones.filter(Boolean).length;
    return opposingCount >= ownCount ? 6 : 1;
  }
  if (
    card.effect.kind === "destroyOneMonster"
  )
    return 5;
  if (card.effect.kind === "destroyLowestAttackWhenOutnumbered") return 6;
  if (card.effect.kind === "destroyAttackerIfTargetDestroyed") return 5;
  if (
    card.effect.kind === "weakenSummonedMonster" ||
    card.effect.kind === "sealSummonedMonsterFaceDown"
  )
    return 5;
  if (
    card.effect.kind === "borrowAttackerDefense" ||
    card.effect.kind === "redirectAttackToHighestDefense" ||
    card.effect.kind === "defensiveFeint"
  )
    return 4;
  if (
    card.effect.kind === "modifyAttackUntilEndTurn" &&
    (card.effect.amount ?? 0) < 0
  )
    return incomingAttack >= state[responder].lifePoints ? 6 : 3;
  if (card.effect.kind === "returnOneMonsterToHand") return 2;
  if (card.effect.kind === "negateOneAttack") return 1;
  return 2;
}

/** Field Monsters that can pay a Tribute now: a Shadow Double cannot on the
 *  turn it appears. */
function tributableIndexes(
  state: ChronicleMatch,
  sideKey: ChronicleSideKey,
): number[] {
  return state[sideKey].monsterZones.flatMap((monster, index) =>
    monster &&
    !(isChronicleToken(monster.cardId) && monster.summonedOnTurn === state.turnNumber)
      ? [index]
      : [],
  );
}

function otherSide(side: ChronicleSideKey): ChronicleSideKey {
  return side === "p1" ? "p2" : "p1";
}

function visibleMonsterThreat(
  state: ChronicleMatch,
  monster: NonNullable<ChronicleMatch["p1"]["monsterZones"][number]>,
): number {
  if (!monster.faceUp) return 0;
  return monster.position === "attack"
    ? monsterAttack(monster, state.activeField, state)
    : monsterDefense(monster);
}

function trapSetPriority(cardId: string): number {
  const card = getChronicleCard(cardId);
  if (card?.cardClass !== "trap") return 0;
  switch (card.effect.kind) {
    case "destroyAllAttackPositionMonsters":
    case "negateAttackAndInflictDamage":
    case "destroyAllMonsters":
    case "endBattlePhase":
      return 8;
    case "summonDefenderFromHand":
      return 7;
    case "destroyAttackerAndDamageBoth":
      return 7;
    case "destroyOneMonster":
    case "destroyLowestAttackWhenOutnumbered":
      return 6;
    case "destroyAttackerIfTargetDestroyed":
    case "weakenSummonedMonster":
    case "sealSummonedMonsterFaceDown":
      return 5;
    case "redirectAttackToHighestDefense":
    case "borrowAttackerDefense":
    case "defensiveFeint":
      return 5;
    case "returnOneMonsterToHand":
      return 5;
    case "destroyOneMagicTrap":
      return 4;
    case "negateOneAttack":
      return 3;
    default:
      return 1;
  }
}

/** How much a Monster's effect is worth to the Keeper when it chooses what to
 *  Summon, on top of ATK + DEF. Exported for tests. */
export function keeperMonsterEffectValue(card: ChronicleCard): number {
  if (card.cardClass !== "monster") return 0;
  switch (card.monsterEffect?.kind) {
    case "sealAllTraps":
    case "destroyStrongestOpponentOnFlip":
    case "recoverMagicOnFlip":
    case "recoverFieldMagicWhenDestroyedByBattle":
    case "setStrongestOpponentFaceDownOnSummon":
    case "destroySetMagicTrapOnTributeSummon":
    case "phaseOutBattlePairAfterDamage":
    case "destroyAttackerOnFlip":
    case "reviveNormalWhenDestroyedByBattle":
    case "sealAttackTraps":
      return 700;
    case "drawOnFlip":
    case "cycleHandsOnFlip":
    case "drawOnBattleDamage":
    case "discardOpponentCardOnBattleDamage":
    case "searchNormalWhenDestroyedByBattle":
    case "drawOnTributeSummon":
    case "surviveBattleOncePerTurn":
    case "alliedElementAttackBoost":
    case "gainAttackOnMagicActivated":
    case "guardOtherMonsters":
      return 500;
    case "healOnFlip":
    case "returnBattleOpponentWhenDestroyed":
    case "destroyAttackerWhenDefenseHolds":
    case "reflectDamageWhenAttacked":
    case "piercingBattleDamage":
    case "changeStrongestOpponentPositionOnFlip":
    case "changeToDefenseWhenAttacked":
    case "gainAttackWhenBattlingStronger":
    case "gainAttackWhileOnlyMonster":
    // These four used to fall through to the 150 default, so the Keeper
    // undervalued 28 Monsters, most of them Epic and up.
    case "gainAttackPerOpponentMonster":
    case "drawWhenDestroyedByBattle":
    case "returnToDeckWhenDestroyed":
    case "weakenAttackerOnFlip":
      return 350;
    // A drawback rather than an upside: the Monster drops to Defense after it
    // attacks. The Keeper now stands it back up, so it keeps the floor value.
    case "shiftToDefenseAfterAttack":
      return 150;
    default:
      return 150;
  }
}

/** A Keeper Monster left in Defense (revived, Summoned by a Snare, pushed back
 *  by its own "after attacking" effect, or Set with no FLIP worth spending)
 *  used to stay there for the rest of the duel, because the Keeper never
 *  changed a position. Before the Battle Phase it now stands one back up, but
 *  only when the field in front of it is empty or it beats a Monster it can
 *  see. A face-down opponent stays unknown. */
function standUpIntent(state: ChronicleMatch): ChronicleActionIntent | null {
  const opposing = state.p1.monsterZones.flatMap((monster, index) =>
    monster ? [index] : [],
  );
  const view = projectMatchForViewer(state, "p2");
  for (let zoneIndex = 0; zoneIndex < state.p2.monsterZones.length; zoneIndex++) {
    const monster = state.p2.monsterZones[zoneIndex];
    if (
      !monster ||
      monster.position !== "defense" ||
      isChronicleToken(monster.cardId) ||
      monster.summonedOnTurn === state.turnNumber ||
      monster.lastPositionChangeTurn === state.turnNumber ||
      monster.lastAttackTurn === state.turnNumber ||
      (monster.positionLockedUntilTurn ?? 0) >= state.turnNumber
    )
      continue;
    const card = getChronicleCard(monster.cardId);
    if (card?.cardClass !== "monster") continue;
    // A Set FLIP Monster is waiting to be attacked; the flip pass above owns it.
    if (!monster.faceUp && card.monsterEffect?.trigger === "onFlip") continue;
    if (monsterAttack(monster, state.activeField, state) <= 0) continue;
    const wins =
      opposing.length === 0 ||
      opposing.some(
        (targetIndex) => (knownBattleMargin(view, zoneIndex, targetIndex) ?? -1) > 0,
      );
    if (!wins) continue;
    return monster.faceUp
      ? { action: "change-position", zoneIndex, position: "attack" }
      : { action: "flip-summon", zoneIndex };
  }
  return null;
}

function chooseMainAction(
  state: ChronicleMatch,
  difficulty: ChronicleAiDifficulty,
): ChronicleActionIntent {
  const side = state.p2;
  const usefulFlip = side.monsterZones.findIndex((monster) => {
    if (
      !monster ||
      monster.faceUp ||
      monster.summonedOnTurn === state.turnNumber ||
      // A sealed Monster cannot be Flip Summoned. The engine refuses it, and a
      // refused Main Phase 1 choice gives up the rest of that Main Phase.
      (monster.positionLockedUntilTurn ?? 0) >= state.turnNumber
    )
      return false;
    const card = getChronicleCard(monster.cardId);
    return (
      card?.cardClass === "monster" &&
      (card.monsterEffect?.kind === "drawOnFlip" ||
        card.monsterEffect?.kind === "cycleHandsOnFlip" ||
        card.monsterEffect?.kind === "healOnFlip" ||
        (card.monsterEffect?.kind ===
          "changeStrongestOpponentPositionOnFlip" &&
          state.p1.monsterZones.some((target) => target?.faceUp)) ||
        (card.monsterEffect?.kind === "destroyStrongestOpponentOnFlip" &&
          state.p1.monsterZones.some(Boolean)) ||
        (card.monsterEffect?.kind === "recoverMagicOnFlip" &&
          side.graveyard.some(
            (id) => getChronicleCard(id)?.cardClass === "magic",
          )))
    );
  });
  if (usefulFlip >= 0) return { action: "flip-summon", zoneIndex: usefulFlip };
  if (
    state.phase === "main1" &&
    difficulty !== "easy" &&
    !(state.turnNumber === 1 && state.firstPlayer === "p2")
  ) {
    const standUp = standUpIntent(state);
    if (standUp) return standUp;
  }
  // Use the closed Magic vocabulary with server-selected legal targets.
  const openMagicTrap = side.magicTrapZones.findIndex((zone) => zone === null);
  const fieldMagicIndex = side.hand
    .map((id, handIndex) => ({ card: getChronicleCard(id), handIndex }))
    .find(
      ({ card }) =>
        card?.cardClass === "magic" &&
        card.magicType === "field" &&
        state.activeField?.cardId !== card.id &&
        side.hand.some((heldId) => {
          const held = getChronicleCard(heldId);
          return (
            held?.cardClass === "monster" &&
            held.element === card.effect.boostElement
          );
        }),
    )?.handIndex ?? -1;
  if (fieldMagicIndex >= 0)
    return { action: "activate-magic", handIndex: fieldMagicIndex };
  if (openMagicTrap >= 0) {
    for (let handIndex = 0; handIndex < side.hand.length; handIndex++) {
      const card = getChronicleCard(side.hand[handIndex]);
      if (!card || card.cardClass !== "magic") continue;
      if (card.magicType === "field") continue;
      const scope = card.effect.targetScope;
      if (card.effect.kind === "callSummon") {
        // The Call spends the Normal Summon on a Level 8 body, which beats any
        // free summon, so it goes first whenever the pair is in hand. The
        // Keeper keeps a margin rather than paying its last Health.
        if (
          !state.normalSummonUsed &&
          side.hand.includes(card.effect.calledMonsterId ?? "") &&
          side.monsterZones.some((zone) => zone === null) &&
          side.lifePoints > (card.effect.healthCost ?? 0) + 1_000
        )
          return { action: "activate-magic", handIndex };
        continue;
      }
      if (card.effect.kind === "summonShadowDoubles") {
        // Worth casting when a Tribute Monster in hand is waiting for bodies.
        const bodies = tributableIndexes(state, "p2").length;
        const waiting = side.hand.some((id) => {
          const held = getChronicleCard(id);
          return (
            held?.cardClass === "monster" &&
            held.monsterEffect?.kind !== "callSummonOnly" &&
            tributeCountForLevel(held.level) > bodies
          );
        });
        if (
          waiting &&
          side.monsterZones.filter((zone) => zone === null).length >=
            (card.effect.amount ?? 2)
        )
          return { action: "activate-magic", handIndex };
        continue;
      }
      if (
        card.effect.kind === "destroyAllOpponentMonsters" ||
        card.effect.kind === "destroyAllMonsters"
      ) {
        const ownCount = side.monsterZones.filter(Boolean).length;
        const opponentCount = state.p1.monsterZones.filter(Boolean).length;
        if (
          opponentCount > 0 &&
          (card.effect.kind === "destroyAllOpponentMonsters" ||
            opponentCount > ownCount)
        )
          return { action: "activate-magic", handIndex };
        continue;
      }
      if (
        card.effect.kind === "destroyAllOpponentMagicTraps" ||
        card.effect.kind === "destroyAllMagicTraps"
      ) {
        const ownCount =
          side.magicTrapZones.filter(Boolean).length +
          (state.activeField?.owner === "p2" ? 1 : 0);
        const opponentCount =
          state.p1.magicTrapZones.filter(Boolean).length +
          (state.activeField?.owner === "p1" ? 1 : 0);
        if (
          opponentCount > 0 &&
          (card.effect.kind === "destroyAllOpponentMagicTraps" ||
            opponentCount > ownCount)
        )
          return { action: "activate-magic", handIndex };
        continue;
      }
      if (card.effect.kind === "destroyActiveField") {
        if (state.activeField?.owner === "p1")
          return { action: "activate-magic", handIndex };
        continue;
      }
      if (
        (card.effect.kind === "drawCards" ||
          card.effect.kind === "drawThenDiscardRandom") &&
        side.deck.length >= (card.effect.amount ?? 1)
      )
        return { action: "activate-magic", handIndex };
      if (card.effect.kind === "healLifePoints" && side.lifePoints <= 6_800)
        return { action: "activate-magic", handIndex };
      if (scope === "ownedFaceUpMonster") {
        // A DEF guard only matters on a Monster that will be attacked in
        // Defense Position; with none, keep the card for a later turn.
        const guardsDefenseOnly =
          card.magicType === "normal" &&
          card.effect.kind === "modifyDefenseUntilEndTurn";
        const legalOwnedTargets = side.monsterZones.flatMap(
          (monster, targetZoneIndex) =>
            monster?.faceUp &&
            (card.magicType !== "equip" || !monster.attachedEquipId) &&
            (!guardsDefenseOnly || monster.position === "defense")
              ? [{ monster, targetZoneIndex }]
              : [],
        );
        if (difficulty === "hard")
          legalOwnedTargets.sort(
            (a, b) =>
              visibleMonsterThreat(state, b.monster) -
              visibleMonsterThreat(state, a.monster),
          );
        const targetZoneIndex = legalOwnedTargets[0]?.targetZoneIndex ?? -1;
        if (targetZoneIndex >= 0)
          return {
            action: "activate-magic",
            handIndex,
            targetZoneIndex,
            targetSide: "p2",
          };
      } else if (
        scope === "opponentMonster" ||
        scope === "opponentLevel4OrLowerMonster" ||
        scope === "anyFaceUpMonster"
      ) {
        const legalOpponentTargets = state.p1.monsterZones.flatMap(
          (monster, targetZoneIndex) => {
            if (!monster) return [];
            const targetCard = getChronicleCard(monster.cardId);
            const legal =
              scope === "anyFaceUpMonster" ||
              card.effect.kind === "changeOneMonsterPosition"
                ? monster.faceUp
                : (scope !== "opponentLevel4OrLowerMonster" ||
                    (monster.faceUp &&
                      targetCard?.cardClass === "monster" &&
                      targetCard.level <= 4)) &&
                  (card.effect.kind !== "destroyLowDefenseMonster" ||
                    (monster.faceUp &&
                      monsterDefense(monster) <= (card.effect.cap ?? 1_000)));
            return legal ? [{ monster, targetZoneIndex }] : [];
          },
        );
        if (difficulty === "hard")
          legalOpponentTargets.sort(
            (a, b) =>
              visibleMonsterThreat(state, b.monster) -
              visibleMonsterThreat(state, a.monster),
          );
        const targetZoneIndex =
          legalOpponentTargets[0]?.targetZoneIndex ?? -1;
        if (targetZoneIndex >= 0)
          return {
            action: "activate-magic",
            handIndex,
            targetZoneIndex,
            targetSide: "p1",
          };
      } else if (scope === "opponentMagicTrap") {
        const targetZoneIndex = state.p1.magicTrapZones.findIndex(Boolean);
        if (targetZoneIndex >= 0)
          return {
            action: "activate-magic",
            handIndex,
            targetZoneIndex,
            targetSide: "p1",
          };
      } else if (scope === "ownGraveyardLevel4OrLowerMonster" || scope === "ownGraveyardMonster") {
        const graveyardIndex = side.graveyard.findIndex((id) => {
          const target = getChronicleCard(id);
          return (
            target?.cardClass === "monster" &&
            (scope === "ownGraveyardMonster"
              ? target.monsterEffect?.kind !== "callSummonOnly"
              : target.level <= 4) &&
            !target.token &&
            (card.effect.kind !== "reviveLevel4OrLowerNormalMonster" ||
              target.monsterType === "normal")
          );
        });
        const needsOpenMonsterZone =
          card.effect.kind === "reviveOneMonster" ||
          card.effect.kind === "reviveLevel4OrLowerMonster" ||
          card.effect.kind === "reviveLevel4OrLowerNormalMonster";
        if (
          graveyardIndex >= 0 &&
          (!needsOpenMonsterZone ||
            side.monsterZones.some((zone) => zone === null))
        )
          return { action: "activate-magic", handIndex, graveyardIndex };
      } else if (scope === "ownGraveyardMagic") {
        // Trading two copies of the same recovery Jutsu repeats the turn
        // forever. Keep looking for a different card, or move on.
        const graveyardIndex = side.graveyard.findIndex(
          (id) => id !== card.id && getChronicleCard(id)?.cardClass === "magic",
        );
        if (graveyardIndex >= 0)
          return { action: "activate-magic", handIndex, graveyardIndex };
      } else if (scope === "ownGraveyardFieldMagic") {
        const graveyardIndex = side.graveyard.findIndex((id) => {
          const target = getChronicleCard(id);
          return target?.cardClass === "magic" && target.magicType === "field";
        });
        if (graveyardIndex >= 0)
          return { action: "activate-magic", handIndex, graveyardIndex };
      } else if (scope === "none" && card.effect.kind !== "healLifePoints")
        return { action: "activate-magic", handIndex };
    }
  }
  if (!state.normalSummonUsed) {
    const openZone = side.monsterZones.findIndex((zone) => zone === null);
    const tributable = tributableIndexes(state, "p2");
    const spareDoubles = tributable.filter((index) =>
      isChronicleToken(side.monsterZones[index]!.cardId),
    ).length;
    const candidates = side.hand.flatMap((id, handIndex) => {
      const card = getChronicleCard(id);
      if (!card || card.cardClass !== "monster") return [];
      // Only its Call can bring a called Monster out.
      if (card.monsterEffect?.kind === "callSummonOnly") return [];
      const tributes = tributeCountForLevel(card.level);
      if (tributes > tributable.length) return [];
      return [{ handIndex, card, tributes }];
    });
    candidates.sort((a, b) => {
      // Prefer a playable low-Level body, but take a Tribute line only when
      // its canonical board value clearly exceeds the expendable bodies.
      const effectValue = keeperMonsterEffectValue;
      // A Tribute paid with a Shadow Double costs nothing on the board, so only
      // the real bodies a Summon would spend count against it.
      const realTributes = (tributes: number) => Math.max(0, tributes - spareDoubles);
      const av =
        a.card.attack +
        a.card.defense +
        effectValue(a.card) * (difficulty === "hard" ? 1.3 : difficulty === "easy" ? 0.35 : 1) -
        realTributes(a.tributes) * (difficulty === "hard" ? 1_850 : difficulty === "easy" ? 2_400 : 2_100);
      const bv =
        b.card.attack +
        b.card.defense +
        effectValue(b.card) * (difficulty === "hard" ? 1.3 : difficulty === "easy" ? 0.35 : 1) -
        realTributes(b.tributes) * (difficulty === "hard" ? 1_850 : difficulty === "easy" ? 2_400 : 2_100);
      return bv - av || a.card.level - b.card.level;
    });
    const choice = candidates[0];
    if (choice) {
      const tributeCandidates = tributable.map((index) => ({
        monster: side.monsterZones[index]!,
        index,
      }));
      if (difficulty === "hard")
        tributeCandidates.sort(
          (a, b) =>
            visibleMonsterThreat(state, a.monster) -
            visibleMonsterThreat(state, b.monster),
        );
      // Shadow Doubles exist to be spent: every difficulty pays with them first.
      tributeCandidates.sort(
        (a, b) =>
          Number(isChronicleToken(b.monster.cardId)) -
          Number(isChronicleToken(a.monster.cardId)),
      );
      const tributeZoneIndexes = tributeCandidates
        .map(({ index }) => index)
        .slice(0, choice.tributes);
      const zoneIndex = openZone >= 0 ? openZone : tributeZoneIndexes[0];
      return {
        action:
          choice.card.monsterEffect?.trigger === "onFlip"
            ? "set-monster"
            : "normal-summon",
        handIndex: choice.handIndex,
        zoneIndex,
        tributeZoneIndexes,
      };
    }
  }
  if (openMagicTrap >= 0) {
    const trapChoices = side.hand.flatMap((id, handIndex) => {
      const card = getChronicleCard(id);
      return card?.cardClass === "trap" &&
        canSupportTrapRequirement(state, "p2", card.effect.requiresFaceUpElement)
        ? [{ handIndex, priority: trapSetPriority(id) }]
        : [];
    });
    if (difficulty === "hard")
      trapChoices.sort((a, b) => b.priority - a.priority);
    const trapIndex = trapChoices[0]?.handIndex ?? -1;
    if (trapIndex >= 0)
      return {
        action: "set-trap",
        handIndex: trapIndex,
        zoneIndex: openMagicTrap,
      };
  }
  if (state.phase === "main1") {
    if (state.turnNumber === 1 && state.firstPlayer === "p2")
      return { action: "enter-end-phase" };
    return { action: "start-battle" };
  }
  return { action: "enter-end-phase" };
}

/**
 * What the Keeper can know about one battle: the attacker's value minus the
 * defender's, read through `previewChronicleBattle`, the same calculation the
 * player's board shows, over the Keeper's own projection, so it never reads a
 * hidden card. It used to keep its own copy of that formula, which missed a
 * defender switching to Defense when attacked, a defender that survives the
 * battle, and the guard rule that makes other targets illegal.
 *
 * null = the defender is face-down, so the outcome is unknown. -1 = the attack
 * is illegal, or it would win but the defender survives.
 */
function knownBattleMargin(
  view: ChronicleProjection,
  attackerIndex: number,
  targetIndex: number,
): number | null {
  const own = view.p2.monsterZones[attackerIndex];
  if (!own) return -1;
  // A Monster the Keeper is about to stand up may still be Set. It knows its
  // own card, so it reads it as face-up.
  const readable: ChronicleProjection = own.faceUp
    ? view
    : {
        ...view,
        p2: {
          ...view.p2,
          monsterZones: view.p2.monsterZones.map((zone, index) =>
            index === attackerIndex && zone ? { ...zone, faceUp: true } : zone,
          ),
        },
      };
  const preview = previewChronicleBattle(readable, attackerIndex, targetIndex);
  if (!preview || !preview.legal) return -1;
  if (preview.kind === "unknown") return null;
  const margin = (preview.attackerValue ?? 0) - (preview.defenderValue ?? 0);
  if (margin > 0 && view.p1.monsterZones[targetIndex]?.battleSurvivalAvailable)
    return -1;
  return margin;
}

/** After a refused attack: every other attack the AI would still take (an
 *  unused attacker into a known-favorable or unknown target, or straight in on
 *  an empty field), then the end of the Battle Phase. */
function battleFallbacks(state: ChronicleMatch, refused: ChronicleActionIntent): ChronicleActionIntent[] {
  if (chronicleAttacksBlocked(state)) return [{ action: "enter-main-2" }];
  const view = projectMatchForViewer(state, "p2");
  const targets = state.p1.monsterZones.flatMap((monster, index) => (monster ? [index] : []));
  const attacks = state.p2.monsterZones.flatMap((monster, attackerZoneIndex): ChronicleActionIntent[] => {
    if (!monster?.faceUp || monster.position !== "attack" || monster.lastAttackTurn === state.turnNumber) return [];
    if (targets.length === 0) return [{ action: "attack", attackerZoneIndex, targetZoneIndex: null }];
    return targets
      .filter((target) => {
        const margin = knownBattleMargin(view, attackerZoneIndex, target);
        return margin === null || margin >= 0;
      })
      .map((targetZoneIndex): ChronicleActionIntent => ({ action: "attack", attackerZoneIndex, targetZoneIndex }));
  });
  const same = (intent: ChronicleActionIntent) => JSON.stringify(intent) === JSON.stringify(refused);
  return [...attacks.filter((intent) => !same(intent)), { action: "enter-main-2" }];
}

function chooseBattleAction(
  state: ChronicleMatch,
  difficulty: ChronicleAiDifficulty,
): ChronicleActionIntent {
  if (chronicleAttacksBlocked(state)) return { action: "enter-main-2" };
  const attackers = state.p2.monsterZones.flatMap((monster, index) =>
    monster?.faceUp &&
    monster.position === "attack" &&
    monster.lastAttackTurn !== state.turnNumber
      ? [{ monster, index }]
      : [],
  );
  if (attackers.length === 0) return { action: "enter-main-2" };
  const targets = state.p1.monsterZones.flatMap((monster, index) =>
    monster ? [{ monster, index }] : [],
  );
  if (targets.length === 0) {
    if (difficulty === "hard")
      attackers.sort(
        (a, b) =>
          monsterAttack(b.monster, state.activeField, state) -
          monsterAttack(a.monster, state.activeField, state),
      );
    return {
      action: "attack",
      attackerZoneIndex: attackers[0].index,
      targetZoneIndex: null,
    };
  }

  const view = projectMatchForViewer(state, "p2");
  if (difficulty === "hard") {
    const favorable = attackers.flatMap((attacker) =>
      targets.flatMap((target) => {
        const margin = knownBattleMargin(view, attacker.index, target.index);
        return margin !== null && margin >= 0
          ? [
              {
                attackerIndex: attacker.index,
                targetIndex: target.index,
                score:
                  margin +
                  visibleMonsterThreat(state, target.monster) * 0.15,
              },
            ]
          : [];
      }),
    );
    favorable.sort((a, b) => b.score - a.score);
    if (favorable[0])
      return {
        action: "attack",
        attackerZoneIndex: favorable[0].attackerIndex,
        targetZoneIndex: favorable[0].targetIndex,
      };

    // A face-down Monster is intentionally treated as unknown. Hard AI uses
    // its strongest available attacker, but never reads the hidden card.
    const hiddenTarget = targets.find(
      ({ monster, index }) =>
        !monster.faceUp && knownBattleMargin(view, attackers[0].index, index) === null,
    );
    if (hiddenTarget) {
      attackers.sort(
        (a, b) =>
          monsterAttack(b.monster, state.activeField, state) -
          monsterAttack(a.monster, state.activeField, state),
      );
      return {
        action: "attack",
        attackerZoneIndex: attackers[0].index,
        targetZoneIndex: hiddenTarget.index,
      };
    }
    return { action: "enter-main-2" };
  }

  // Preserve the simple zone order and hidden-card uncertainty, but a weak
  // first body must not stop stronger, unused attackers from taking a turn.
  for (const attacker of attackers) {
    const knownFavorable = targets.find(({ index }) => {
      const margin = knownBattleMargin(view, attacker.index, index);
      return margin === null || margin >= 0;
    });
    if (knownFavorable) return {
      action: "attack",
      attackerZoneIndex: attacker.index,
      targetZoneIndex: knownFavorable.index,
    };
  }
  return { action: "enter-main-2" };
}

/**
 * The AI's next move for seat p2, then the fallbacks to try in order if the
 * engine refuses it; null when it is not p2's move. Pure: it only reads `state`
 * (the same view advanceAi always used), so a server seat outside an AI match
 * (a Cinderhold NPC in a war card duel, api/_npc-card-duel-driver.ts) can ask
 * the same question and send the answer through the real duel route.
 */
export function chooseAiIntents(
  state: ChronicleMatch,
  difficulty: AiMatchSession["difficulty"],
): ChronicleActionIntent[] | null {
  if (state.status !== "active") return null;
  if (state.responseWindow) {
    if (state.responseWindow.responder !== "p2") return null;
    const zoneIndex = state.responseWindow.eligibleZoneIndexes
      .slice()
      .sort(
        (a, b) =>
          trapResponsePriority(state, "p2", b) -
          trapResponsePriority(state, "p2", a),
      )
      .find((index) => trapResponsePriority(state, "p2", index) > 0);
    return zoneIndex === undefined
      ? [{ action: "pass-response" }]
      : [{ action: "activate-trap", zoneIndex }, { action: "pass-response" }];
  }
  if (state.activePlayer !== "p2") return null;
  const intent: ChronicleActionIntent =
    state.phase === "draw" || state.phase === "standby"
      ? { action: "advance-phase" }
      : state.phase === "battle"
        ? chooseBattleAction(state, difficulty)
        : state.phase === "end"
          ? { action: "end-turn" }
          : chooseMainAction(state, difficulty);
  // A refused Main Phase 1 choice used to end the turn outright and throw
  // the Battle Phase away with it; try to fight first. A refused attack
  // likewise tries the other attacks before the Battle Phase ends.
  const fallbacks: ChronicleActionIntent[] =
    state.phase === "draw" || state.phase === "standby"
      ? [{ action: "advance-phase" }]
      : state.phase === "battle"
        ? battleFallbacks(state, intent)
        : state.phase === "end"
          ? [{ action: "end-turn" }]
          : state.phase === "main1"
            ? [{ action: "start-battle" }, { action: "enter-end-phase" }]
            : [{ action: "enter-end-phase" }];
  return [intent, ...fallbacks];
}

/** Continue server AI decisions until the human must act or answer a response. */
export function advanceAi(
  session: AiMatchSession,
  now = Date.now(),
  onAiStep?: AiStepListener,
): void {
  let safety = 0;
  while (session.state.status === "active" && safety++ < 100) {
    const state = session.state;
    const candidates = chooseAiIntents(state, session.difficulty);
    if (!candidates) break;
    let applied: ReturnType<typeof applyAction> | undefined;
    for (const candidate of candidates) {
      applied = applyAction(state, "p2", candidate, now);
      if (applied.ok) break;
    }
    if (!applied?.ok) break;
    session.state = applied.state;
    onAiStep?.(session.state);
  }
  syncTerminal(session);
}

export function applyPlayerAction(
  session: AiMatchSession,
  intent: ChronicleActionIntent,
  now = Date.now(),
  onAiStep?: AiStepListener,
): { ok: true } | { ok: false; error: string } {
  if (
    session.rulesVersion !== CHRONICLE_RULES_VERSION ||
    session.state.rulesVersion !== CHRONICLE_RULES_VERSION
  )
    return {
      ok: false,
      error: "This duel used retired rules; start a new duel.",
    };
  if (session.status !== "active")
    return { ok: false, error: "The duel is over." };
  const out = applyAction(session.state, "p1", intent, now);
  if (!out.ok) return { ok: false, error: out.error };
  session.state = out.state;
  // Preserve the player's committed board before an automatic response can
  // remove its cards. Replay must show the cause before the Keeper's answer.
  onAiStep?.(session.state);
  advanceAi(session, now, onAiStep);
  syncTerminal(session);
  return { ok: true };
}

export function isDone(session: AiMatchSession): boolean {
  syncTerminal(session);
  return session.status === "done";
}

export function forfeit(session: AiMatchSession): void {
  if (session.status !== "active") return;
  const out = applyAction(session.state, "p1", { action: "forfeit" });
  if (out.ok) session.state = out.state;
  syncTerminal(session);
}

export function projectAiMatch(session: AiMatchSession): AiMatchProjection {
  return {
    matchId: session.matchId,
    aiDifficulty: session.difficulty,
    aiDeckName:
      session.opponentDeckName ??
      CHRONICLE_AI_DIFFICULTY_DETAILS[session.difficulty].deckName,
    ...projectMatchForViewer(session.state, "p1"),
    winnerResult: resultFor(session.state),
    // A resumed Hall Ladder duel still knows its bout (display only: the
    // settle reads the sealed session, never this).
    ...(session.hallLadder ? { hallLadderBout: session.hallLadder.bout } : {}),
  };
}
