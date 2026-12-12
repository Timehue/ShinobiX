// ── DEV-ONLY Pet Showdown harness ────────────────────────────────────────────
// Drives PetShowdownBattle with a scripted MOCK turn generator so the cinematic
// playback layer (camera, lunges, projectiles, popups, HUD, attrition, result)
// can be iterated without a backend or login. NOT part of the shipped app —
// reachable only at /showdownpreview.html in `vite dev`, and not listed in the
// production build inputs. The mock mimics the /api/pet/showdown turn contract;
// the real numbers always come from the server engine.
import { createRoot } from "react-dom/client";
import { StrictMode, useEffect, useRef, useState } from "react";
import { installShowdownLifecycleProbe } from "./lib/showdown-lifecycle-probe";
import "./index.css";
import "./styles/layout/adaptive-stages.css";
import "./screens/PetShowdown.css";
import { PetShowdownBattle } from "./components/PetShowdownBattle";
import { rawPetPool } from "./data/pet-pool";
import { STARTER_PETS } from "./data/starter-pets";
import { balanceBuiltInPetTemplate } from "./lib/pet-balance";
import type { Pet } from "./types/pet";
import {
    SHOWDOWN_COST_BASIC,
    SHOWDOWN_COST_MAX,
    SHOWDOWN_COST_MIN,
    SHOWDOWN_COST_PER_POWER,
    SHOWDOWN_COST_CONTROL_FLOOR,
    SHOWDOWN_COST_SUSTAIN_FLOOR,
    SHOWDOWN_HEAVY_PROMOTE_MULT,
    SHOWDOWN_HEAVY_COST_PREMIUM,
    SHOWDOWN_HOLD_HEAVY,
    SHOWDOWN_HOLD_SUPER,
    SHOWDOWN_PRIORITY_HEAVY,
    SHOWDOWN_PRIORITY_LIGHT,
    SHOWDOWN_PRIORITY_NORMAL,
    SHOWDOWN_PRIORITY_SUPER,
    SHOWDOWN_ATTRITION_START,
    SHOWDOWN_GUARD_COST,
    SHOWDOWN_REST_PCT,
    SHOWDOWN_REST_FLAT,
    SHOWDOWN_STAMINA_REFERENCE,
    SHOWDOWN_STAMINA_POOL_SCALE,
    SHOWDOWN_STAMINA_REGEN_PCT,
    SHOWDOWN_STAMINA_REGEN_FLAT,
    SHOWDOWN_OVERDRAFT_HP_PER_POINT,
    SHOWDOWN_METER_MAX,
    SHOWDOWN_METER_ON_HIT_DEALT,
    SHOWDOWN_METER_ON_HIT_TAKEN,
    SHOWDOWN_SUPER_POWER_MULT,
    SHOWDOWN_FORMAT_SIZE,
    SHOWDOWN_ELEMENT_BEATS,
    SHOWDOWN_TURN_CAP,
    showdownAttritionPct,
} from "../../shared/pet-showdown-contract";
import type {
    ShowdownCommand,
    ShowdownEvent,
    ShowdownFormat,
    ShowdownPetView,
    ShowdownStateView,
    ShowdownTurnResponse,
} from "./lib/pet-showdown-api";

/* Cost/pace/hold are DERIVED from the shared contract, never hardcoded. The
   harness previously carried a copy of the retired three-band table (18/32/52),
   so the one tool for iterating the HUD without a backend could not show the
   thing most recently built — no haymaker row, no charging state, no real EN
   ladder. Deriving keeps it honest: the numbers can only drift if the FORMULA
   changes, and the formula lives here in one place. */
function mockCost(power: number, kind: string): number {
    const base = Math.max(SHOWDOWN_COST_MIN, Math.min(SHOWDOWN_COST_MAX, Math.round(power * SHOWDOWN_COST_PER_POWER)));
    if (kind === "stun" || kind === "freeze" || kind === "confuse") return Math.max(base, SHOWDOWN_COST_CONTROL_FLOOR);
    if (kind === "heal") return Math.max(base, SHOWDOWN_COST_SUSTAIN_FLOOR);
    return base;
}

/* The engine sizes each pool off bulk; the harness has no bulk curve, so it
   takes the reference pet — one number, still off the contract, so the EN bar
   drains at the rate the real ladder is priced against. */
const MOCK_MAX_STAMINA = Math.round(SHOWDOWN_STAMINA_REFERENCE * SHOWDOWN_STAMINA_POOL_SCALE);

const PREVIEW_PARAMS = new URLSearchParams(window.location.search);
const LIFECYCLE_PROBE = PREVIEW_PARAMS.has("lifecycle") ? installShowdownLifecycleProbe() : null;
const ENGINE_REVIEW = PREVIEW_PARAMS.get("eventreview");
let actualReviewTurns: Record<string, { initialState: ShowdownStateView; turn: ShowdownTurnResponse; turns?: ShowdownTurnResponse[] }> = {};
// Static status fixture for checking compact plates and touch-readable labels.
const HUD_QA = PREVIEW_PARAMS.has("hudqa");
const ROSTER_PET_ID = PREVIEW_PARAMS.get("rosterpet")?.trim() || null;
const ENEMY_PET_ID = PREVIEW_PARAMS.get("enemypet")?.trim() || null;
const ROSTER_QA = ROSTER_PET_ID !== null;
// ?facingqa renders the exact live 1v1 regression pair from the owner report.
// ?facingqa2 renders the later 2v2 report: Oni Hound + Pebble Tortoise against
// Coral Serval + Terra Porcupine. ?format=3v3 keeps the ordinary harness cast
// but fields three pets per side so formation/facing regressions are visible.
// Every variant uses the real PetShowdownBattle path.
const FACING_QA = PREVIEW_PARAMS.has("facingqa");
const FACING_QA_2V2 = PREVIEW_PARAMS.has("facingqa2");
const FORMAT: ShowdownFormat = PREVIEW_PARAMS.get("format") === "3v3"
    ? "3v3"
    : (ROSTER_QA || (FACING_QA && !FACING_QA_2V2)) ? "1v1" : "2v2";
const PREVIEW_SESSION_ID = PREVIEW_PARAMS.get("session")?.trim() || "devharness";
const FIELD_SIZE = SHOWDOWN_FORMAT_SIZE[FORMAT];

/** The engine derives an action's presentation weight server-side; mirror it
 *  off the same priority ladder so the VFX tier under test is the one the wire
 *  actually carries. */
function mockWeight(move: ShowdownPetView["moves"][number], superCast: boolean): "light" | "normal" | "heavy" {
    // ?heavy — VFX iteration switch: every damaging cast reports HEAVY so the
    // elemental set-piece tier (tsunami / tornado / fire wash) fires on every
    // strike instead of only when a real haymaker lands. Presentation-only,
    // dev-only, and exactly what this harness exists for.
    if (new URLSearchParams(window.location.search).has("heavy") && move.power > 0) return "heavy";
    if (superCast || move.priority <= SHOWDOWN_PRIORITY_HEAVY) return "heavy";
    return move.priority >= SHOWDOWN_PRIORITY_LIGHT ? "light" : "normal";
}

/** Damage is the one number the harness has to invent — the engine's formula is
 *  server-only. Only the SHAPE is real: a share of the target's bar that tracks
 *  move power, so a fight lasts the handful of rounds a real one does and the
 *  attrition tail is reachable instead of theoretical. */
function mockDamage(target: Pet, power: number, superCast: boolean): number {
    const share = (0.06 + power / 1400) * (superCast ? SHOWDOWN_SUPER_POWER_MULT : 1);
    return Math.max(1, Math.round(Math.max(1, target.hp) * share));
}

let actualMoveKits: Record<string, ShowdownPetView["moves"]> = {};
function mockKit(pet: Pet): ShowdownPetView["moves"] {
    return actualMoveKits[pet.id] ?? legacyMockKit(pet);
}

function legacyMockKit(pet: Pet): ShowdownPetView["moves"] {
    const effectFor = (kind: string) => kind === "damage" ? "Straight damage"
        : kind === "barrier" ? "Absorbs incoming damage"
        : kind === "burn" ? "Burns for 2 more rounds · 82% hit"
        : `${kind} · reduced hit`;
    const role = String(pet.role ?? "defender");
    const el = pet.element ?? "None";
    const high = pet.rarity === "legendary" || pet.rarity === "mythic";
    const derivedKind = role === "defender" ? "protect"
        : role === "sage" ? "weather"
        : role === "assassin" ? (high ? "mark" : "buff")
        : (high ? "slow" : "debuff");
    const derivedName = derivedKind === "weather"
        ? (({ Fire: "Heat Haze", Water: "Downpour", Wind: "Gale Front", Earth: "Duststorm", Lightning: "Thunderhead" } as Record<string, string>)[el] ?? "Front")
        : ({ protect: "Bulwark", buff: "Kindle", mark: "Mark", slow: "Mire", debuff: "Glare" }[derivedKind] ?? "Focus");
    const authored = (pet.jutsus ?? []).filter((j) => j.kind !== "move" && !j.signature);
    const tacticalKinds = new Set(["buff", "heal", "debuff", "mark", "slow", "barrier", "shield", "absorb", "weather", "protect", "haste", "taunt"]);
    const attackKinds = new Set(["damage", "crush", "wound", "push", "pull", "pivot", "lifesteal", "dot", "burn", "freeze", "confuse", "stun", "debuff", "mark", "slow", "movelock"]);
    const tacticalPreference: Record<string, string[]> = {
        defender: ["protect", "barrier", "shield", "absorb", "buff", "heal", "taunt", "weather", "debuff", "haste"],
        sage: ["weather", "buff", "barrier", "shield", "absorb", "protect", "heal", "haste", "debuff", "taunt"],
        assassin: ["buff", "haste", "mark", "debuff", "slow", "weather", "barrier", "shield", "protect"],
        tracker: ["debuff", "slow", "mark", "buff", "haste", "weather", "barrier", "shield", "protect", "heal", "taunt"],
    };
    const tactical = [...authored].filter((j) => tacticalKinds.has(j.kind))
        .sort((a, b) => {
            const order = tacticalPreference[role] ?? tacticalPreference.defender;
            const rankA = order.indexOf(a.kind), rankB = order.indexOf(b.kind);
            return (rankA < 0 ? 999 : rankA) - (rankB < 0 ? 999 : rankB);
        })[0]
        ?? { name: derivedName, power: derivedKind === "protect" ? 90 : derivedKind === "weather" ? 70
            : derivedKind === "mark" ? 95 : derivedKind === "slow" ? 105 : derivedKind === "buff" ? 120 : 110, kind: derivedKind };
    const attacks = authored.filter((j) => attackKinds.has(j.kind) && j !== tactical)
        .sort((a, b) => b.power - a.power).slice(0, 2);
    const fallbacks: Record<string, [string, string]> = {
        Fire: ["Ember Lash", "Inferno Pulse"], Water: ["Tidal Rush", "Riptide Surge"],
        Wind: ["Gale Cut", "Skyward Cyclone"], Earth: ["Faultline Drive", "Stonewave Burst"],
        Lightning: ["Arc Flash", "Thunderclap"], None: ["Spirit Strike", "Spirit Burst"],
    };
    const fallbackNames = fallbacks[el] ?? fallbacks.None;
    const attackBase = attacks[0]?.power ?? 0;
    const usedNames = new Set(authored.map((j) => j.name));
    while (attacks.length < 2) {
        const slot = attacks.length;
        let name = fallbackNames[slot], suffix = 2;
        while (usedNames.has(name)) name = `${fallbackNames[slot]} ${suffix++}`;
        usedNames.add(name);
        attacks.push({ name, kind: "damage", signature: false, cooldown: 0, currentCooldown: 0,
            power: Math.max(24, Math.round(attackBase ? Math.min(220, attackBase * 0.66) : 320 * (slot === 0 ? 0.13 : 0.18))) });
    }
    const mockMove = (j: { name: string; power: number; kind: string }, forcedClass?: "physical" | "special" | "status") => {
        const cls = forcedClass ?? (["crush", "wound", "push", "pull", "lifesteal"].includes(j.kind) ? "physical"
            : ["damage", "burn", "dot", "freeze"].includes(j.kind) ? "special" : "status") as "physical" | "special" | "status";
        return ({
            name: j.name,
            power: j.power,
            kind: j.kind,
            cost: mockCost(j.power, j.kind),
            signature: false,
            priority: j.power <= 80 ? SHOWDOWN_PRIORITY_LIGHT : SHOWDOWN_PRIORITY_NORMAL,
            hold: 0,
            effect: effectFor(j.kind),
            element: el,
            cls,
            ...(cls === "special" && el !== "None" ? { synergyElement: SHOWDOWN_ELEMENT_BEATS[el] } : {}),
        });
    };
    const moves: ShowdownPetView["moves"] = [
        // Sealed neutral/physical exactly like the engine's basic Tackle — no
        // STAB, wheel-neutral both ways.
        { name: "Tackle", power: 34, kind: "damage", cost: SHOWDOWN_COST_BASIC, signature: false, priority: SHOWDOWN_PRIORITY_LIGHT, hold: 0, effect: "Straight damage", element: "None", cls: "physical" as const },
        mockMove(tactical),
        ...attacks.map((move) => mockMove(move, "special")),
    ];
    // Mirror promoteHeavy: the kit's biggest damage move becomes the haymaker.
    let best = -1;
    let eligible = 0;
    for (let i = 2; i < moves.length; i++) {
        if (moves[i].kind !== "damage" || moves[i].power <= 0) continue;
        eligible += 1;
        if (best < 0 || moves[i].power > moves[best].power) best = i;
    }
    if (best > 0 && eligible >= 2) {
        const power = Math.round(moves[best].power * SHOWDOWN_HEAVY_PROMOTE_MULT);
        moves[best] = {
            ...moves[best],
            power,
            cost: Math.min(SHOWDOWN_COST_MAX, Math.round(mockCost(power, moves[best].kind) * SHOWDOWN_HEAVY_COST_PREMIUM)),
            priority: SHOWDOWN_PRIORITY_HEAVY,
            hold: SHOWDOWN_HOLD_HEAVY,
        };
    }
    moves.splice(2, 2, ...moves.slice(2).sort((a, b) => (a.hold - b.hold) || (a.cost - b.cost) || (a.power - b.power)));
    moves.push({
        name: `${pet.element ?? "Spirit"} Overdrive`,
        power: 96, kind: "damage", cost: 0, signature: true,
        priority: SHOWDOWN_PRIORITY_SUPER, hold: SHOWDOWN_HOLD_SUPER, effect: "Spends the full meter",
        element: pet.element ?? "None", cls: "special" as const,
        ...(pet.element && SHOWDOWN_ELEMENT_BEATS[pet.element] ? { synergyElement: SHOWDOWN_ELEMENT_BEATS[pet.element] } : {}),
    });
    return moves;
}

function poolPet(index: number): Pet {
    return balanceBuiltInPetTemplate({ ...rawPetPool[index] }) as Pet;
}

// ?lineup=0,4,16,8,12 — review switch: pick the pool indices for
// player0,player1,bench,enemy0,enemy1 so any ROLE (and therefore any derived
// utility — protect/weather/mark/slow) is reachable from the bench. Defaults
// to the original fixed cast.
const LINEUP = (() => {
    const raw = new URLSearchParams(window.location.search).get("lineup");
    const picked = (raw ?? "").split(",").map((n) => Number(n.trim())).filter((n) => Number.isInteger(n) && n >= 0 && n < rawPetPool.length);
    return picked.length === 5 ? picked : [0, 4, 16, 8, 12];
})();
const crystalBear = rawPetPool.find((pet) => pet.id === "legendary-9");
if (FACING_QA && !crystalBear) throw new Error("facing QA requires legendary-9 Crystal Bear");
const reportedOniHound = rawPetPool.find((pet) => pet.id === "mythic-4");
const reportedCoralServal = rawPetPool.find((pet) => pet.id === "rare-32");
const reportedTerraPorcupine = rawPetPool.find((pet) => pet.id === "rare-48");
const reportedPebbleTortoise = STARTER_PETS.find((entry) => entry.pet.id === "starter-earth")?.pet;
const requestedRosterPet = ROSTER_PET_ID ? rawPetPool.find((pet) => pet.id === ROSTER_PET_ID) : null;
const requestedEnemyPet = ENEMY_PET_ID ? rawPetPool.find((pet) => pet.id === ENEMY_PET_ID) : rawPetPool.find((pet) => pet.id === "rare-24");
if (ROSTER_QA && (!requestedRosterPet || !requestedEnemyPet)) {
    throw new Error(`roster QA requires valid rosterpet/enemypet ids (${ROSTER_PET_ID ?? "missing"}/${ENEMY_PET_ID ?? "rare-24"})`);
}
if (FACING_QA_2V2 && (!reportedOniHound || !reportedCoralServal || !reportedTerraPorcupine || !reportedPebbleTortoise)) {
    throw new Error("2v2 facing QA requires the four owner-reported pet identities");
}
const playerPets = FACING_QA_2V2
    ? [
        balanceBuiltInPetTemplate({ ...reportedOniHound! }) as Pet,
        { ...reportedPebbleTortoise! },
    ]
    : ROSTER_QA
    ? [balanceBuiltInPetTemplate({ ...requestedRosterPet! }) as Pet]
    : FACING_QA
    ? [{
        ...poolPet(LINEUP[0]),
        id: "starter-lightning",
        name: "Raijin Hound",
        element: "Lightning" as const,
        evolutionStage: 2 as const,
        rarity: "legendary" as const,
    }]
    : [poolPet(LINEUP[0]), poolPet(LINEUP[1]), poolPet(LINEUP[2])];
const enemyPets = FACING_QA_2V2
    ? [
        balanceBuiltInPetTemplate({ ...reportedCoralServal! }) as Pet,
        balanceBuiltInPetTemplate({ ...reportedTerraPorcupine! }) as Pet,
    ]
    : ROSTER_QA
    ? [balanceBuiltInPetTemplate({ ...requestedEnemyPet! }) as Pet]
    : FACING_QA
    ? [balanceBuiltInPetTemplate({ ...crystalBear! }) as Pet]
    : [poolPet(LINEUP[3]), poolPet(LINEUP[4]), ...(FORMAT === "3v3" ? [poolPet(20)] : [])];

// ?elements=Wind,Earth,None,Lightning,Fire — review switch: remap the lineup's
// elements in order (player0, player1, player2-bench, enemy0, enemy1) so every
// element's volumetric set-piece and Overdrive is reachable from one harness
// session instead of whatever the fixed pool indices happen to carry.
{
    const elementsParam = new URLSearchParams(window.location.search).get("elements");
    if (elementsParam) {
        const list = elementsParam.split(",").map((s) => s.trim()).filter(Boolean);
        [...playerPets, ...enemyPets].forEach((pet, i) => {
            if (list[i]) pet.element = list[i] as Pet["element"];
        });
    }
}

function petView(pet: Pet): ShowdownPetView {
    const maxHp = Math.max(1, Math.round(pet.hp));
    const hp = world.hp.get(pet.id) ?? maxHp;
    return {
        id: pet.id,
        name: pet.name,
        element: pet.element ?? "None",
        role: pet.role ?? "tracker",
        rarity: pet.rarity,
        templateId: pet.id,
        level: 30,
        hp,
        maxHp,
        stamina: world.stamina.get(pet.id) ?? MOCK_MAX_STAMINA,
        maxStamina: MOCK_MAX_STAMINA,
        meter: world.meter.get(pet.id) ?? 0,
        ko: hp <= 0,
        guarding: HUD_QA && pet.id === playerPets[0]?.id,
        benched: world.benched.has(pet.id),
        speed: pet.speed ?? 30,
        // A winded pet loses its next action and may not rotate out — the pair
        // of flags the command deck filters on, so the harness can reach the
        // "nobody can act" round the deck has to resolve on its own.
        skipsNextAction: world.winded.has(pet.id),
        canSwitchOut: !world.winded.has(pet.id),
        // ?meter also satisfies HOLDS: the flag means "the signature is
        // castable NOW", and the hold would otherwise gate it two rounds.
        readiness: new URLSearchParams(window.location.search).has("meter") ? 99 : world.round,
        statuses: HUD_QA ? [
            { kind: "burn", rounds: 2, magnitude: 12 },
            { kind: "shield", rounds: 3, magnitude: 40 },
        ] : [],
        moves: mockKit(pet),
    };
}

// Mutable mock world the fake server advances each turn.
const world = {
    round: 0,
    hp: new Map<string, number>(),
    meter: new Map<string, number>(),
    stamina: new Map<string, number>(),
    winded: new Set<string>(),
    // The visual harness must preserve Protect's real two-part lifecycle: a
    // successful block is active for this round, while the next consecutive
    // attempt fails. Without these markers the preview rendered Bulwark as a
    // generic damage move and could never exercise the production failure VFX.
    protectedThisRound: new Set<string>(),
    lastProtectedRound: new Map<string, number>(),
    // Pets beyond the field size start on the bench. The ordinary 2v2 harness
    // carries one reserve; ?format=3v3 fields that same third pet instead.
    benched: new Set<string>([]),
    // Standing arena weather, mirroring the engine's session.weather.
    weather: null as { element: string; until: number } | null,
};
for (const pet of playerPets.slice(FIELD_SIZE)) world.benched.add(pet.id);
// ?glass — review switch: enemies open at 20% health so one signature is
// lethal and the KO ceremony (impact frame, crowd eruption, scar, extended
// fall beat) is reachable in a single order instead of a five-round grind.
const GLASS_ENEMIES = new URLSearchParams(window.location.search).has("glass");
for (const pet of [...playerPets, ...enemyPets]) {
    world.hp.set(pet.id, Math.round(pet.hp * (GLASS_ENEMIES && enemyPets.some((e) => e.id === pet.id) ? 0.2 : 1)));
    // ?meter — review switch: every pet opens with a FULL signature meter, so
    // the super cinematics are castable from round one instead of after five
    // rounds of charging. Dev-only, presentation-iteration tooling.
    world.meter.set(pet.id, new URLSearchParams(window.location.search).has("meter") ? 100 : 0);
    world.stamina.set(pet.id, MOCK_MAX_STAMINA);
}

function stateView(finished = false, outcome: "win" | "loss" | null = null): ShowdownStateView {
    return {
        sessionId: PREVIEW_SESSION_ID,
        format: FORMAT,
        tier: "warrior",
        turnCap: SHOWDOWN_TURN_CAP,
        round: world.round,
        attritionAt: SHOWDOWN_ATTRITION_START,
        finished,
        outcome,
        player: playerPets.map((p) => petView(p)),
        enemy: enemyPets.map((p) => petView(p)),
        enemyTeamName: "Harness Pack",
        ...(world.weather && world.round <= world.weather.until
            ? { weather: { element: world.weather.element, roundsLeft: Math.max(0, world.weather.until - world.round + 1) } }
            : {}),
    };
}

function hit(targetId: string, damage: number): boolean {
    const hp = Math.max(0, (world.hp.get(targetId) ?? 1) - damage);
    world.hp.set(targetId, hp);
    return hp <= 0;
}

/** A side is beaten only when its BENCH is gone too — a fallen field slot is
 *  refilled at round end, not a defeat. */
function teamAlive(team: Pet[]): boolean {
    return team.some((p) => (world.hp.get(p.id) ?? 0) > 0);
}

/** Stamina moves by the contract's own numbers, so the EN bar in the HUD
 *  empties, refills and gates the deck the way it does against the engine. */
function spendStamina(petId: string, cost: number): number {
    const left = Math.max(0, (world.stamina.get(petId) ?? MOCK_MAX_STAMINA) - cost);
    world.stamina.set(petId, left);
    return left;
}

function restStamina(petId: string): number {
    const gained = Math.round(MOCK_MAX_STAMINA * SHOWDOWN_REST_PCT) + SHOWDOWN_REST_FLAT;
    const left = Math.min(MOCK_MAX_STAMINA, (world.stamina.get(petId) ?? 0) + gained);
    world.stamina.set(petId, left);
    return left;
}

async function mockSubmitTurn(commands: ShowdownCommand[]): Promise<ShowdownTurnResponse | null> {
    await new Promise((resolve) => setTimeout(resolve, 250));
    world.round += 1;
    world.protectedThisRound.clear();
    const events: ShowdownEvent[] = [{ t: "roundStart", round: world.round }];
    const livingEnemy = () => enemyPets.find((p) => (world.hp.get(p.id) ?? 0) > 0 && !world.benched.has(p.id));
    const livingPlayer = () => playerPets.find((p) => (world.hp.get(p.id) ?? 0) > 0 && !world.benched.has(p.id));

    // The overdraft's stolen turn is paid at the top of the round, before
    // anything else can be spent on it.
    for (const pet of [...playerPets, ...enemyPets]) {
        if (!world.winded.has(pet.id)) continue;
        world.winded.delete(pet.id);
        if ((world.hp.get(pet.id) ?? 0) <= 0 || world.benched.has(pet.id)) continue;
        events.push({
            t: "skip", actorId: pet.id, reason: "winded",
            actorSide: playerPets.some((p) => p.id === pet.id) ? "player" : "enemy",
        });
    }

    // Switches resolve first, like the real engine.
    for (const c of commands) {
        if (c.kind !== "switch") continue;
        world.benched.add(c.petId);
        world.benched.delete(c.benchPetId);
        events.push({ t: "switch", side: "player", outId: c.petId, inId: c.benchPetId, reinforcement: false });
    }

    // Player commands play out roughly as issued.
    for (const c of commands) {
        if (c.kind === "switch") continue;
        const actor = playerPets.find((p) => p.id === c.petId);
        // Honor the PICKED target like the real engine's resolveTarget does
        // (requested id if alive, first living foe as the fallback). The mock
        // used to always hit the first living enemy, which made the bench lie
        // about targeting: every attack landed on the same pet regardless of
        // what the player selected.
        const requested = c.kind === "move" || c.kind === "super" ? c.targetId : "";
        const target = enemyPets.find((p) => p.id === requested && (world.hp.get(p.id) ?? 0) > 0 && !world.benched.has(p.id)) ?? livingEnemy();
        if (!actor || (world.hp.get(actor.id) ?? 0) <= 0) continue;
        if (c.kind === "guard" || c.kind === "rest") {
            // Rest buys stamina back and heals NOTHING — what you give the turn
            // up for is the pool, never the bar above it.
            const staminaAfter = c.kind === "guard" ? spendStamina(actor.id, SHOWDOWN_GUARD_COST) : restStamina(actor.id);
            events.push({
                t: "action", actorId: actor.id, actorSide: "player", moveName: c.kind === "guard" ? "Guard" : "Catch Breath",
                moveKind: c.kind, element: actor.element ?? "None", delivery: "self", weight: "light", super: false,
                targets: [{ id: actor.id, damage: 0, heal: 0, effectiveness: "neutral", guarded: false, ko: false, applied: c.kind }],
                staminaAfter, meterAfter: world.meter.get(actor.id) ?? 0, overexerted: false,
            });
            continue;
        }
        const kitPeek = mockKit(actor);
        const peeked = c.kind === "super" ? kitPeek[kitPeek.length - 1] : kitPeek[c.moveIndex] ?? kitPeek[0];
        if (peeked?.kind === "weather") {
            // Mirror the engine: the arena takes the caster's element for a
            // fixed window, overwriting whatever stood before.
            world.weather = { element: actor.element ?? "None", until: world.round + 3 };
            const staminaAfterW = spendStamina(actor.id, peeked.cost);
            events.push({
                t: "action", actorId: actor.id, actorSide: "player", moveName: peeked.name,
                moveKind: "weather", element: actor.element ?? "None", delivery: "self", weight: "light", super: false,
                targets: [{ id: actor.id, damage: 0, heal: 0, effectiveness: "neutral", guarded: false, ko: false, applied: "weather" }],
                staminaAfter: staminaAfterW, meterAfter: world.meter.get(actor.id) ?? 0, overexerted: false,
            });
            continue;
        }
        if (peeked?.kind === "protect") {
            const chained = world.lastProtectedRound.get(actor.id) === world.round - 1;
            const staminaAfterP = spendStamina(actor.id, peeked.cost);
            if (!chained) {
                world.protectedThisRound.add(actor.id);
                world.lastProtectedRound.set(actor.id, world.round);
            }
            events.push({
                t: "action", actorId: actor.id, actorSide: "player", moveName: peeked.name,
                moveKind: "protect", element: actor.element ?? "None", delivery: "self", weight: "light", super: false,
                targets: [{
                    id: actor.id, damage: 0, heal: 0, effectiveness: "neutral", guarded: false, ko: false,
                    applied: chained ? "failed" : "protect",
                }],
                staminaAfter: staminaAfterP, meterAfter: world.meter.get(actor.id) ?? 0, overexerted: false,
            });
            continue;
        }
        // Mirror the engine's SELF_KINDS: a ward or a self-buff lands on the
        // caster and deals nothing. The mock used to throw every one of them at
        // the foe as a hit, so Iron Brace drew its ward on the enemy it "struck".
        if (peeked && c.kind !== "super" && ["buff", "haste", "move", "shield", "barrier", "absorb"].includes(peeked.kind)) {
            const staminaAfterS = spendStamina(actor.id, peeked.cost);
            const stored = peeked.kind === "barrier" || peeked.kind === "absorb" ? "shield" : peeked.kind === "move" ? "haste" : peeked.kind;
            events.push({
                t: "action", actorId: actor.id, actorSide: "player", moveName: peeked.name,
                moveKind: peeked.kind, element: peeked.element ?? actor.element ?? "None", delivery: "self", weight: "light", super: false,
                targets: [{ id: actor.id, damage: 0, heal: 0, effectiveness: "neutral", guarded: false, ko: false, applied: stored }],
                staminaAfter: staminaAfterS, meterAfter: world.meter.get(actor.id) ?? 0, overexerted: false,
            });
            continue;
        }
        if (!target) break;
        const kit = mockKit(actor);
        const superCast = c.kind === "super";
        const move = superCast ? kit[kit.length - 1] : kit[c.moveIndex] ?? kit[0];
        // Overdraft: the move fires whatever the pool says, and the shortfall is
        // paid in HP now and in next round's action.
        const pool = world.stamina.get(actor.id) ?? MOCK_MAX_STAMINA;
        const cost = superCast ? 0 : move.cost;
        const overexerted = cost > pool;
        const staminaAfter = spendStamina(actor.id, cost);
        const overexertDamage = overexerted ? (cost - pool) * SHOWDOWN_OVERDRAFT_HP_PER_POINT : 0;
        if (overexertDamage > 0) hit(actor.id, overexertDamage);
        if (overexerted) world.winded.add(actor.id);
        const damage = mockDamage(target, move.power, superCast);
        const ko = hit(target.id, damage);
        const meter = superCast ? 0 : Math.min(SHOWDOWN_METER_MAX, (world.meter.get(actor.id) ?? 0) + SHOWDOWN_METER_ON_HIT_DEALT);
        world.meter.set(actor.id, meter);
        events.push({
            t: "action", actorId: actor.id, actorSide: "player",
            moveName: move.name,
            // Mirror the engine: the MOVE decides the staging — contact
            // kinds and the neutral jab charge in, elemental casts throw.
            moveKind: move.kind, element: move.element,
            delivery: superCast ? "ranged" : move.cls === "physical" || move.element === "None" ? "melee" : "ranged",
            weight: mockWeight(move, superCast), super: superCast,
            targets: [{ id: target.id, damage, heal: 0, effectiveness: world.round % 3 === 0 ? "super" : "neutral", guarded: false, ko }],
            staminaAfter, meterAfter: meter,
            overexerted, ...(overexertDamage > 0 ? { overexertDamage } : {}),
        });
        if (ko && !teamAlive(enemyPets)) {
            events.push({ t: "end", outcome: "win" }, { t: "roundEnd", round: world.round });
            return { ok: true, events, state: stateView(true, "win"), practice: true };
        }
    }

    // Enemy replies.
    for (const enemy of enemyPets) {
        if ((world.hp.get(enemy.id) ?? 0) <= 0 || world.benched.has(enemy.id)) continue;
        const target = livingPlayer();
        if (!target) break;
        const protectedTarget = world.protectedThisRound.has(target.id);
        const damage = protectedTarget ? 0 : mockDamage(target, 60, false);
        const ko = damage > 0 ? hit(target.id, damage) : false;
        const meter = Math.min(SHOWDOWN_METER_MAX, (world.meter.get(target.id) ?? 0) + SHOWDOWN_METER_ON_HIT_TAKEN);
        world.meter.set(target.id, meter);
        events.push({
            t: "action", actorId: enemy.id, actorSide: "enemy", moveName: "Fang Rush",
            moveKind: "damage", element: enemy.element ?? "None", delivery: "melee", weight: "normal", super: false,
            targets: [{
                id: target.id, damage, heal: 0, effectiveness: "neutral", guarded: protectedTarget, ko,
                ...(protectedTarget ? { applied: "protect" } : {}),
            }],
            staminaAfter: spendStamina(enemy.id, SHOWDOWN_COST_BASIC), meterAfter: world.meter.get(enemy.id) ?? 0,
            overexerted: false,
        });
        if (ko && !teamAlive(playerPets)) {
            events.push({ t: "end", outcome: "loss" }, { t: "roundEnd", round: world.round });
            return { ok: true, events, state: stateView(true, "loss") };
        }
    }
    if (world.round === 2) {
        const victim = livingPlayer();
        if (victim) events.push({ t: "dot", targetId: victim.id, targetSide: "player", kind: "burn", damage: 24, ko: false });
    }

    // End-of-round upkeep: stamina turns over for everyone, bench included.
    for (const pet of [...playerPets, ...enemyPets]) {
        if ((world.hp.get(pet.id) ?? 0) <= 0) continue;
        const regen = Math.round(MOCK_MAX_STAMINA * SHOWDOWN_STAMINA_REGEN_PCT) + SHOWDOWN_STAMINA_REGEN_FLAT;
        world.stamina.set(pet.id, Math.min(MOCK_MAX_STAMINA, (world.stamina.get(pet.id) ?? 0) + regen));
    }

    // Reinforcements: the bench fills an empty field slot at round end.
    for (const [side, team] of [["player", playerPets], ["enemy", enemyPets]] as const) {
        let fielded = team.filter((p) => (world.hp.get(p.id) ?? 0) > 0 && !world.benched.has(p.id)).length;
        for (const pet of team) {
            if (fielded >= FIELD_SIZE) break;
            if ((world.hp.get(pet.id) ?? 0) <= 0 || !world.benched.has(pet.id)) continue;
            world.benched.delete(pet.id);
            fielded += 1;
            const fallen = team.find((p) => (world.hp.get(p.id) ?? 0) <= 0 && !world.benched.has(p.id));
            events.push({ t: "switch", side, outId: fallen?.id ?? pet.id, inId: pet.id, reinforcement: true });
        }
    }

    // There is no round limit and no judge — a fight ends when a team falls.
    // What stops it running forever is attrition: from SHOWDOWN_ATTRITION_START
    // every living pet bleeds a ramping share of its own bar, both sides alike.
    const bleedPct = showdownAttritionPct(world.round);
    if (bleedPct > 0) {
        for (const pet of [...playerPets, ...enemyPets]) {
            if ((world.hp.get(pet.id) ?? 0) <= 0 || world.benched.has(pet.id)) continue;
            const damage = Math.max(1, Math.round(Math.max(1, pet.hp) * bleedPct));
            const ko = hit(pet.id, damage);
            events.push({
                t: "dot", targetId: pet.id, kind: "attrition", damage, ko,
                targetSide: playerPets.some((p) => p.id === pet.id) ? "player" : "enemy",
            });
        }
        if (!teamAlive(enemyPets)) {
            events.push({ t: "end", outcome: "win" }, { t: "roundEnd", round: world.round });
            return { ok: true, events, state: stateView(true, "win"), practice: true };
        }
        if (!teamAlive(playerPets)) {
            events.push({ t: "end", outcome: "loss" }, { t: "roundEnd", round: world.round });
            return { ok: true, events, state: stateView(true, "loss") };
        }
    }
    events.push({ t: "roundEnd", round: world.round });
    return { ok: true, events, state: stateView() };
}

/** ?frames&capture keeps contact/recovery frames available after a fast beat.
 * This gallery belongs only to the dev harness, never the shipping battle. */
function ReviewFrames() {
    const [frames, setFrames] = useState<Array<{ label: string; image: string }>>([]);
    useEffect(() => {
        let lastAnnouncement = "";
        const timers = new Set<number>();
        // Keep a bounded lead-in so a reviewer can inspect the actual dash,
        // not just the spark after the announcement has already fired.
        const leadIn: Array<{ at: number; image: string }> = [];
        const capture = window.setInterval(() => {
            const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="pet-showdown-root"] canvas');
            if (!canvas) return;
            leadIn.push({ at: performance.now(), image: canvas.toDataURL("image/jpeg", 0.8) });
            if (leadIn.length > 4) leadIn.shift();
        }, 120);
        const observer = new MutationObserver(() => {
            const message = document.querySelector('[data-testid="pet-showdown-root"] [aria-live]')?.textContent ?? "";
            const switching = message.includes(" takes the field.") || message.startsWith("The enemy sends in ");
            if (message === lastAnnouncement || (!message.includes(" used ") && !switching)) return;
            lastAnnouncement = message;
            if (!switching) {
                const now = performance.now();
                setFrames(current => [...current, ...leadIn.map(frame => ({
                    label: `${message} (−${Math.round(now - frame.at)} ms)`, image: frame.image,
                }))].slice(-24));
            }
            for (const delay of switching ? [80, 900, 1800, 2700] : [80, 200, 320, 550, 900]) {
                const timer = window.setTimeout(() => {
                    timers.delete(timer);
                    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="pet-showdown-root"] canvas');
                    if (!canvas) return;
                    setFrames(current => [...current, { label: `${message} (+${delay} ms)`, image: canvas.toDataURL("image/jpeg", 0.88) }].slice(-24));
                }, delay);
                timers.add(timer);
            }
        });
        observer.observe(document.body, { subtree: true, childList: true, characterData: true });
        return () => { observer.disconnect(); timers.forEach(window.clearTimeout); window.clearInterval(capture); };
    }, []);
    return <details style={{ position: "fixed", top: 4, left: "20%", width: "60%", zIndex: "var(--z-combat-hud)", color: "white", background: "#111e", padding: 8 }}>
        <summary>Review frames ({frames.length})</summary>
        <div style={{ maxHeight: "85vh", overflow: "auto" }}>
            {frames.map((frame, index) => <figure key={`${index}:${frame.label}`} style={{ margin: "8px 0" }}>
                <figcaption style={{ fontSize: 12 }}>{frame.label}</figcaption>
                <img src={frame.image} alt={frame.label} style={{ display: "block", width: "100%" }} />
            </figure>)}
        </div>
    </details>;
}

function LifecycleReadout() {
    const [sample, setSample] = useState(() => LIFECYCLE_PROBE?.snapshot());
    useEffect(() => {
        const id = LIFECYCLE_PROBE?.poll(() => setSample(LIFECYCLE_PROBE.snapshot()));
        return () => window.clearInterval(id);
    }, []);
    return <pre aria-label="Lifecycle metrics" style={{ margin: 4, maxWidth: 440, whiteSpace: "pre-wrap" }}>{JSON.stringify(sample)}</pre>;
}

function Harness() {
    const review = PREVIEW_PARAMS.has("vfxreview") || !!ENGINE_REVIEW;
    const engineReview = ENGINE_REVIEW ? actualReviewTurns[ENGINE_REVIEW] : undefined;
    const [moveIndex, setMoveIndex] = useState(Number(PREVIEW_PARAMS.get("move") ?? 1));
    const [verdict, setVerdict] = useState(PREVIEW_PARAMS.get("verdict") ?? "hit");
    const [playing, setPlaying] = useState(PREVIEW_PARAMS.has("play"));
    const engineRoundIndex = useRef(0);
    const [battleMounted, setBattleMounted] = useState(true);
    const [battleEpoch, setBattleEpoch] = useState(0);
    const [auditRounds, setAuditRounds] = useState(0);
    const moves = mockKit(playerPets[0]);
    const reviewSubmit = async (): Promise<ShowdownTurnResponse | null> => {
        if (LIFECYCLE_PROBE) setAuditRounds(value => value + 1);
        if (LIFECYCLE_PROBE && PREVIEW_PARAMS.has("failturn")) return null;
        if (engineReview) return engineReview.turns?.[engineRoundIndex.current++] ?? engineReview.turn;
        const actor = playerPets[0], move = moves[moveIndex] ?? moves[0];
        const self = ["barrier", "shield", "protect", "buff", "haste", "heal", "weather", "absorb"].includes(move.kind);
        const target = self ? actor : enemyPets[0];
        const damage = verdict === "hit" && !self ? Math.round(target.hp * .12) : 0;
        const event: ShowdownEvent = { t: "action", actorId: actor.id, actorSide: "player", moveName: move.name, moveKind: move.kind,
            element: move.element, delivery: self ? "self" : move.signature ? "ranged" : move.cls === "physical" || move.element === "None" ? "melee" : "ranged",
            weight: mockWeight(move, move.signature), super: move.signature,
            targets: [{ id: target.id, damage, heal: move.kind === "heal" && verdict === "hit" ? 20 : 0, effectiveness: "neutral", guarded: verdict === "block", ko: false,
                ...(verdict === "miss" ? { applied: "failed" } : verdict === "block" ? { applied: "protect" } : move.kind !== "damage" ? { applied: move.kind } : {}) }],
            staminaAfter: MOCK_MAX_STAMINA, meterAfter: SHOWDOWN_METER_MAX, overexerted: false };
        return { ok: true, practice: true, events: [{ t: "roundStart", round: 1 }, event, { t: "roundEnd", round: 1 }], state: stateView() };
    };
    if (ENGINE_REVIEW && !engineReview) return <p role="alert">Engine review requires the actual-event QA build.</p>;
    return (
        <>
        {battleMounted && <PetShowdownBattle
            key={`${battleEpoch}:${review ? `${moveIndex}:${verdict}:${LIFECYCLE_PROBE ? "continuous" : playing}` : "battle"}`}
            initialState={engineReview?.initialState ?? stateView()}
            playerPets={engineReview ? [] : playerPets}
            sharedImages={{}}
            submitTurn={review ? reviewSubmit : mockSubmitTurn}
            spectator={review && playing}
            reducedMotion={PREVIEW_PARAMS.has("reduced") ? true : undefined}
            onForfeit={() => window.location.reload()}
            onFinished={(outcome, settlement) => console.log("[harness] finished", outcome, settlement)}
            onExit={() => window.location.reload()}
            onRematch={() => window.location.reload()}
        />}
        {review && <div style={{ position: "fixed", top: 5, left: 5, zIndex: 99999, padding: 8, background: "#11202eee", color: "white", fontSize: 12 }}>
            {engineReview ? <span>Live engine round: {ENGINE_REVIEW} </span> : <><label>Review move <select aria-label="Review move" value={moveIndex} onChange={e => setMoveIndex(Number(e.target.value))}>
                {moves.map((move, i) => <option key={i} value={i}>{move.name}{move.signature ? " · Signature" : ""}</option>)}
            </select></label>{" "}
            <select aria-label="Review outcome" value={verdict} onChange={e => setVerdict(e.target.value)}>
                <option value="hit">Hit</option><option value="miss">Miss</option><option value="block">Block</option>
            </select>{" "}</>}
            <button onClick={() => { engineRoundIndex.current = 0; setPlaying(p => !p); }}>{playing ? "Pause review" : "Play review"}</button>
            <div>{engineReview ? "Actual engine events and state" : actualMoveKits[playerPets[0].id] ? "Actual engine loadout" : "Legacy mock loadout"} · {PREVIEW_PARAMS.has("reduced") ? "Reduced motion" : "Full motion"}</div>
            {LIFECYCLE_PROBE && <>
                <div>Reviewed rounds: {auditRounds}</div>
                <button onClick={() => { engineRoundIndex.current = 0; setBattleMounted(value => !value); }}>{battleMounted ? "Unmount battle" : "Mount battle"}</button>
                <button onClick={() => { engineRoundIndex.current = 0; setBattleEpoch(value => value + 1); }}>Restart battle</button>
                <LifecycleReadout />
            </>}
        </div>}
        {PREVIEW_PARAMS.has("frames") && PREVIEW_PARAMS.has("capture") && <ReviewFrames />}
        </>
    );
}

/* Warm both sides before the first frame, exactly as every shipping entry
 * does. The harness fields REAL pets with real templateIds, so it resolves real
 * GLBs — and an unwarmed model suspends against a null fallback. Skipping this
 * would leave the tool used to review the battle's visuals showing an empty
 * arena for its opening seconds. */
void fetch("/showdown-moves-qa.json")
    .then(async response => { if (response.ok && response.headers.get("content-type")?.includes("json")) actualMoveKits = await response.json(); })
    .catch(() => undefined)
    .then(async () => {
        if (ENGINE_REVIEW) actualReviewTurns = await fetch("/showdown-events-qa.json").then(response => response.json());
    })
    .then(() => { if (PREVIEW_PARAMS.has("vfxreview") && !actualMoveKits[playerPets[0].id]) throw new Error("VFX review requires the actual-loadout QA build"); })
    .then(() => import("./lib/pet-model-preload"))
    .then((m) => m.warmShowdownModels(ENGINE_REVIEW && actualReviewTurns[ENGINE_REVIEW] ? actualReviewTurns[ENGINE_REVIEW].initialState : stateView(), ENGINE_REVIEW ? [] : playerPets))
    .catch(() => undefined)
    .finally(() => createRoot(document.getElementById("root")!).render(PREVIEW_PARAMS.has("strict") ? <StrictMode><Harness /></StrictMode> : <Harness />));

// The battle portals into document.body; an HMR re-eval would orphan the old
// portal and stack a second HUD. Full reload keeps the harness truthful.
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload());
