// DEV-ONLY harness to eyeball the Battle Tower fight board without a server.
// Served at /towerfx.html by vite dev. Mocks an active session showcasing EVERY
// board system at once: squad + enemy formation with the boss in back, one large
// pylon / ward / hazard zone, TERRAIN PILLARS (biome obstacle art), BOARD OBJECTS
// (healing font + squad-held & enemy-held shrines), a primed VOLLEY telegraph
// (violet tiles + banner), GEYSER VENTS (idle + primed pulse), and the boss-kit
// encounter chips (hunt/strike/aegis/geyser).
//
// TWO MODES
//   /towerfx.html         static board — one sealed snapshot, nothing advances.
//   /towerfx.html?live    SESSION HARNESS — a scripted in-page "server" answers
//                         real commands, so the board actually advances when you
//                         click Attack / a jutsu / Wait.
//
// The live mode drives the screen exclusively through BattleTowerFight's own
// injectable seams (`actionFn` + `stateFn`, which already default to the real
// HTTP calls). Nothing in the combat screen, engine, or adapter is modified or
// special-cased for the harness — it is the same code path a real run takes,
// with the network swapped out. That is what makes it usable as a verification
// fixture: anything you can see here, the real client would render too.
import { createRoot } from "react-dom/client";
import "./index.css";
import "./styles/late-normalize.css";
import "./styles/veiled-steel.css";
import "./styles/layout/adaptive-shell.css";
import "./styles/layout/adaptive-stages.css";
import "./styles/layout/adaptive-tools.css";
import "./styles/lite-fx-compositing.css";
import { BattleTowerFight } from "./screens/BattleTowerFight";
import { useViewportContract } from "./lib/use-viewport-contract";
import { towerHexDistance } from "./lib/tower-grid";
import { rollTowerEnvironment, placeTowerEnvironment } from '../../shared/tower-environment';
import type {
    TowerSession,
    TowerActor,
    TowerActionInput,
    TowerActionResponse,
} from "./lib/towers-api";

// The showcase uses the shipped STANDARD arena. Major bosses retain 14×10 and
// early Story tutorials use 12×8; the combat screen reads either size from the
// sealed session and applies the same responsive scale path.
const previewParams = new URLSearchParams(window.location.search);
const W = previewParams.get("map") === "major" ? 14 : previewParams.get("map") === "legacy" ? 18 : 12;
const H = previewParams.get("map") === "compact" ? 8 : previewParams.get("map") === "legacy" ? 12 : 10;
const at = (x: number, y: number) => y * W + x;
function neighbors(pos: number): number[] {
    const x = pos % W, y = Math.floor(pos / W);
    const even = x % 2 === 0;
    const d = even ? [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [0, 1]] : [[1, 1], [1, 0], [0, -1], [-1, 0], [-1, 1], [0, 1]];
    return d.map(([dx, dy]) => { const nx = x + dx, ny = y + dy; return nx < 0 || nx >= W || ny < 0 || ny >= H ? -1 : ny * W + nx; }).filter(n => n >= 0);
}
const zone = (c: number) => [c, ...neighbors(c)];

function enemy(id: string, visual: string, name: string, pos: number, hp = 300, maxHp = 300): TowerActor {
    return {
        id, side: "enemy", name, ownerSlug: null, ai: true,
        hp, maxHp, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100,
        shield: 0, statuses: [], pos, character: { specialty: "Taijutsu", stats: {}, visual },
    };
}

// The Warden's primed volley: a violet telegraph centred on the squad's tile-region.
const STRIKE_TILES = zone(at(3, 5));

const session: TowerSession = {
    towerId: "celestial", runId: "preview", floor: 6, seed: 1, partySize: 2,
    sealedCatalogFloor: { id: 6, name: "Warden's Crossfire", objective: "defeat-all", roundBudget: 8 },
    map: {
        width: W, height: H, biome: "forest",
        // Scattered terrain pillars (non-adjacent, like the server's scatterTerrain).
        blockedTiles: [at(4, 1), at(6, 3), at(7, 4), at(7, 5), at(7, 7), at(9, 9)],
        hazardTiles: [], objectiveTiles: [],
        // Candidate pool; the shared server roll below selects one of each kind.
        features: [
            { kind: "pylon", tiles: zone(at(6, 2)), element: "Fire", weakenElement: "Water", percent: 25, label: "Flame Pylon" },
            { kind: "pylon", tiles: zone(at(8, 2)), element: "Earth", weakenElement: "Lightning", percent: 25, label: "Stone Pylon" },
            { kind: "pylon", tiles: zone(at(7, 5)), element: "Wind", weakenElement: "Fire", percent: 25, label: "Gale Pylon" },
            { kind: "ward", tiles: zone(at(8, 7)), percent: 20, label: "Warded Stone" },
            { kind: "hazard", tiles: zone(at(6, 8)), percent: 12, label: "Frost Spikes" },
        ],
        // Board objects: a healing spring on the flank, a squad-held shrine (cyan ring —
        // Rill's ally stands on it) and an enemy-held shrine (rose ring).
        boardObjects: [
            { kind: "font", resource: "hp", percent: 8, cap: 120, tiles: [at(3, 3)], label: "Healing Spring" },
            { kind: "shrine", percent: 10, tiles: [at(5, 5)], label: "Battle Shrine" },
            { kind: "shrine", percent: 10, tiles: [at(9, 8)], label: "Battle Shrine" },
        ],
        // Dynamic hazards: three geyser vents (the first is PRIMED — it joins the crimson
        // telegraph below to show the about-to-erupt pulse; the other two idle-pulse).
        dynamicHazards: [{ kind: "geyser", tiles: [at(5, 3), at(9, 6), at(11, 8)], pct: 4, everyRounds: 3 }],
        // The volley's tiles double into the crimson channel like the server's union
        // (the client subtracts them back out for the violet read). The primed vent
        // rides the same channel so its eruption telegraphs a round ahead.
        nextRoundHazardTiles: [...STRIKE_TILES, at(5, 3)],
    },
    actors: [
        {
            id: "sq-0", side: "squad", name: "Rill", ownerSlug: "rill", ai: false,
            hp: 8200, maxHp: 10000, chakra: 220, maxChakra: 300, stamina: 180, maxStamina: 250,
            shield: 0, statuses: [{ name: "Increase Damage Given", rounds: 2, kind: "positive", percent: 30 }], pos: at(3, 5),
            cooldowns: { "raiton-spear": 1 },
            itemCharges: { "kunai": 3, "rejuvenation-potion": 2, "smoke-bomb": 1 },
            character: {
                specialty: "Ninjutsu", stats: {},
                jutsu: [
                    { id: "fireball", name: "Great Fireball", element: "Fire", type: "Ninjutsu", ap: 60, range: 2, effectPower: 60, chakraCost: 100, staminaCost: 30, method: "AOE_CIRCLE" },
                    { id: "raiton-spear", name: "Lightning Spear", element: "Lightning", type: "Ninjutsu", ap: 60, range: 3, effectPower: 70, chakraCost: 120, staminaCost: 40, cooldown: 2 },
                    { id: "venom-fang", name: "Venom Fang", element: "Earth", type: "Ninjutsu", ap: 60, range: 2, effectPower: 45, chakraCost: 80, staminaCost: 20, tags: [{ name: "Poison", percent: 12 }] },
                    { id: "inner-focus", name: "Inner Focus", type: "Ninjutsu", ap: 40, range: 0, target: "SELF", chakraCost: 40, tags: [{ name: "Heal" }, { name: "Decrease Damage Taken", percent: 25 }] },
                    { id: "poison-mire", name: "Poison Mire", element: "Earth", type: "Ninjutsu", ap: 60, range: 4, target: "EMPTY_GROUND", chakraCost: 60, tags: [{ name: "Poison", percent: 12 }] },
                ],
                pvpItems: [
                    { id: "katana", name: "Katana", slot: "hand", weaponEp: 35, weaponRange: 1, apCost: 40 },
                    { id: "kunai", name: "Kunai", slot: "thrown", weaponEp: 20, weaponRange: 4, apCost: 40 },
                    { id: "rejuvenation-potion", name: "Rejuv. Potion", slot: "potion", restoreChakra: 80, restoreStamina: 60, apCost: 35 },
                    { id: "smoke-bomb", name: "Smoke Bomb", slot: "item", weaponEffect: "Decrease Damage Taken", weaponEffectValue: 25, apCost: 35 },
                ],
                equipment: { hand: "katana", thrown: "kunai", potion: "rejuvenation-potion", item: "smoke-bomb" },
            },
        },
        // A squadmate HOLDING the near shrine (its ring reads cyan).
        { id: "sq-1", side: "squad", name: "Roku", ownerSlug: null, ai: true, hp: 1200, maxHp: 1500, chakra: 90, maxChakra: 120, stamina: 90, maxStamina: 120, shield: 0, statuses: [], pos: at(5, 5), character: { specialty: "Taijutsu", stats: {} } },
        // Formation: grunts in two ranks (cols 9-10), boss anchoring the back (col 11).
        enemy("en-0", "bandit", "Bandit", at(9, 4)),
        enemy("en-1", "archer", "Archer", at(10, 3), 270, 270),
        enemy("en-2", "brute", "Brute", at(9, 5), 570, 570),
        enemy("en-3", "acolyte", "Acolyte", at(10, 7), 250, 250),
        enemy("en-4", "bandit", "Bandit", at(9, 7)),
        // This one HOLDS the far shrine (its ring reads rose).
        enemy("en-5", "archer", "Archer", at(9, 8), 270, 270),
        {
            ...enemy("boss", "warden", "Spire Warden", at(11, 6), 2520, 2520),
            shield: 300, // the aegis it raised at the 60% gate
            character: {
                specialty: "Taijutsu", stats: {}, visual: "warden", boss: true, mechanic: "bulwark",
                aiTargetMode: "squishiest", aegis: { shieldPct: 12 },
                bossStrike: { kind: "volley", pct: 8, radius: 1, everyRounds: 3 },
            },
        },
        { id: "npc-0", side: "npc", name: "Allied Genin", ownerSlug: null, ai: true, hp: 430, maxHp: 600, chakra: 100, maxChakra: 100, stamina: 100, maxStamina: 100, shield: 0, statuses: [{ name: "Poison", rounds: 2, kind: "negative", percent: 12 }], pos: at(4, 3), character: { specialty: "Taijutsu", stats: {}, visual: "genin" } },
    ],
    turnQueue: ["sq-0", "sq-1", "en-0", "en-1", "en-2", "en-3", "en-4", "en-5", "boss"],
    activeIndex: 0, round: 3, activeAp: 100, actionsThisTurn: 0,
    objectiveState: { kind: "defeat-all", completed: false, failed: false },
    phaseState: { bossId: "boss", pendingPhases: [30], triggeredPhases: [60] },
    status: "active", winner: null,
    groundEffects: [
        { id: "gz-demo", owner: "p1", name: "Poison Mire", rounds: 2, tiles: [at(0, 7), at(1, 7), at(2, 7), at(0, 8), at(1, 8), at(2, 8)], tags: [{ name: "Poison", percent: 12 }] },
    ],
    // The primed volley (violet tiles + the danger banner this round).
    bossStrike: { tiles: STRIKE_TILES, round: 3, pct: 8, kind: "volley", label: "Spire Warden's barrage" },
    routeChoice: {
        id: "elite-shortcut",
        label: "Elite Shortcut",
        summary: "Enemies gain 18% health and 10% damage; a clear earns 25% more score.",
        scoreMultiplier: 1.25,
    },
    log: [
        "The fight begins.",
        "A Spire Warden anchors the enemy formation.",
        "Rill lays Poison Mire across 7 tiles for 2 rounds.",
        "Spire Warden enters a new phase (60% HP).",
        "Spire Warden raises an aegis. A shield of 302 forms around it!",
        "Roku restores 120 HP at Healing Spring.",
        "⚠ Spire Warden's barrage charges. The marked ground erupts at round's end!",
    ],
};

// Match production's environment budget and footprint, while keeping this
// scripted preview's actors at their authored demonstration positions.
const inBounds = (tile: number) => tile >= 0 && tile < W * H;
session.actors = session.actors.filter(actor => inBounds(actor.pos));
session.turnQueue = session.turnQueue.filter(id => session.actors.some(actor => actor.id === id));
session.map.blockedTiles = session.map.blockedTiles.filter(inBounds);
session.map.nextRoundHazardTiles = session.map.nextRoundHazardTiles?.filter(inBounds);
session.groundEffects = session.groundEffects?.map(effect => ({ ...effect, tiles: effect.tiles.filter(inBounds) }));
for (const zone of [...session.map.features ?? [], ...session.map.boardObjects ?? [], ...session.map.dynamicHazards ?? []]) {
    zone.tiles = zone.tiles?.filter(inBounds);
}
session.map.features = placeTowerEnvironment(
    rollTowerEnvironment(session.map.features ?? [], session.seed), W, H, session.seed,
    session.actors.map(actor => actor.pos),
);
const environmentTiles = new Set(session.map.features.flatMap(feature => feature.tiles));
session.map.blockedTiles = session.map.blockedTiles.filter(tile => !environmentTiles.has(tile));
for (const object of session.map.boardObjects ?? []) object.tiles = object.tiles?.filter(tile => !environmentTiles.has(tile));
for (const hazard of session.map.dynamicHazards ?? []) hazard.tiles = hazard.tiles?.filter(tile => !environmentTiles.has(tile));

// ── Session harness ("?live") ────────────────────────────────────────────────
// A deterministic stand-in for api/towers: it owns the session, applies a
// coarse effect per command, and bumps `actionVersion` so the screen's own
// adoption guard (`next.actionVersion >= current.actionVersion`) accepts it.
// Deliberately NOT a combat simulator — it exists to make the real screen
// advance through real state transitions, not to reproduce server damage.
const live = previewParams.has("live");
const requestedVariant = previewParams.get("variant");
const variant = previewParams.has("team") || requestedVariant === "team-pvp" ? "team-pvp"
    : requestedVariant === "hunt" || requestedVariant === "world-boss" || requestedVariant === "caravan-ambush" ? requestedVariant : "tower";
const reviewBiome = previewParams.get("biome");
if (reviewBiome && ["forest", "central", "snow", "volcano", "shadow"].includes(reviewBiome)) {
    session.map.biome = reviewBiome as typeof session.map.biome;
}

// The static board is an ART showcase: it parks the squad in its own read-safe
// formation. Live mode starts the player adjacent to the front grunt so Attack,
// weapons, and short-range jutsu are actually
// exercisable. Only the live session is moved; the showcase is untouched.
const LIVE_PLAYER_TILE = at(8, 4);
const liveSession: TowerSession = {
    ...session,
    actionVersion: 0,
    actors: session.actors.map((actor) => (actor.id === "sq-0" ? { ...actor, pos: LIVE_PLAYER_TILE } : actor)),
};

// Exercise the production variant gates without changing the action transport.
if (previewParams.has("solo")) liveSession.partySize = 1;
if (variant === "team-pvp") {
    liveSession.actors = liveSession.actors.filter(actor => ["sq-0", "sq-1", "en-0", "en-1"].includes(actor.id));
    liveSession.actors = liveSession.actors.map(actor => ({ ...actor, ai: false, ownerSlug: actor.ownerSlug ?? actor.id }));
    liveSession.turnQueue = liveSession.actors.map(actor => actor.id);
    liveSession.bossStrike = undefined;
    liveSession.phaseState = { pendingPhases: [], triggeredPhases: [] };
}
if (previewParams.has("waiting")) liveSession.activeIndex = 1;
if (previewParams.has("companion")) {
    liveSession.pendingCompanion = { petId: "preview-wolf", name: "Stormveil Guardian Wolf", hp: 400, damage: 60 };
}
if (previewParams.has("spire")) {
    liveSession.ascensionTier = 1;
    if (previewParams.has("intro")) liveSession.round = 1;
}
if (previewParams.has("done")) {
    liveSession.status = "done";
    liveSession.winner = "squad";
    liveSession.actors = liveSession.actors.map(actor => actor.side === "enemy" ? { ...actor, hp: 0 } : actor);
}

// Optional mechanics fixture; all consequences here are preview-only.
if (new URLSearchParams(location.search).has('tactics')) {
    const pylon = liveSession.map.features?.find(feature => feature.kind === 'pylon');
    liveSession.towerTactics = {version:1,signature:'marked-strike',disruptedPylons:[],chargeBaits:0,avoidedStrikes:0,squadKnockouts:[],telegraph:{kind:'marked-strike',origin:liveSession.actors.find(a=>a.side==='enemy')!.pos,targetId:'sq-0'}};
    if(pylon) liveSession.actors.find(a=>a.id==='sq-0')!.pos=pylon.tiles[0];
    liveSession.bossStrike={tiles:[liveSession.actors.find(a=>a.id==='sq-0')!.pos],round:liveSession.round,pct:14,kind:'marked-strike',label:'Spire Warden: Death Mark'};
}
// Squad strike fixtures (preview-only): ?soak marks a shared circle on the
// player; ?channel starts the boss channelling with part of the bar dealt.
if (previewParams.has('soak')) {
    const me = liveSession.actors.find(a => a.id === 'sq-0')!;
    const tiles = Array.from({ length: liveSession.map.width * liveSession.map.height }, (_, t) => t)
        .filter(t => towerHexDistance(t, me.pos, liveSession.map.width) <= 2 && !liveSession.map.blockedTiles.includes(t));
    liveSession.bossStrike = { tiles, round: liveSession.round, pct: 5, kind: 'soak', soakers: 3, center: me.pos, label: "Spire Warden's crushing mark" };
}
if (previewParams.has('channel')) {
    const boss = liveSession.actors.find(a => a.id === liveSession.phaseState.bossId) ?? liveSession.actors.find(a => a.side === 'enemy')!;
    liveSession.phaseState = { ...liveSession.phaseState, bossId: boss.id };
    liveSession.bossStrike = { tiles: [boss.pos], round: liveSession.round, pct: 12, kind: 'channel', center: boss.pos, breakHp: 900, hpAtPrime: boss.hp + Math.max(0, boss.shield) + 340, label: `${boss.name}'s gathering storm` };
}
let current: TowerSession = live ? liveSession : session;
let version = 0;

/** Rotate to the next actor so turn-dependent UI (active ring, command
 *  enablement, the round counter) actually moves between commands.
 *
 * Every AI in between is resolved in the same step, which is what the real
 * endpoint does: a command returns a session where it is your turn again. Without
 * this the harness hands control to an AI actor and the command bar correctly
 * disables itself, leaving the board un-driveable after exactly one click. */
function advanceTurn(from: TowerSession): TowerSession {
    const queue = from.turnQueue;
    const isLocal = (id: string) => from.actors.some((a) => a.id === id && !a.ai);
    let index = from.activeIndex;
    let round = from.round;
    const skipped: string[] = [];
    for (let step = 0; step < queue.length; step++) {
        index = (index + 1) % queue.length;
        if (index === 0) round += 1;
        if (isLocal(queue[index])) break;
        skipped.push(queue[index]);
    }
    const barks = skipped.map((id) => {
        const actor = from.actors.find((a) => a.id === id);
        return `${actor?.name ?? id} takes its turn.`;
    });
    return {
        ...from,
        activeIndex: index,
        round,
        activeAp: 100,
        actionsThisTurn: 0,
        log: [...from.log, ...barks].slice(-40),
    };
}

function describe(action: TowerActionInput): string {
    switch (action.type) {
        case "jutsu": return `Rill casts ${action.jutsuId}.`;
        case "attack": return `Rill strikes ${action.targetId}.`;
        case "weapon": return `Rill swings ${action.itemId ?? "a weapon"}.`;
        case "item": return `Rill uses ${action.itemId ?? "an item"}.`;
        case "move": case "dash": return `Rill moves to tile ${action.tile}.`;
        default: return `Rill performs ${action.type}.`;
    }
}

/** Apply a visible consequence so it is obvious the board advanced. Offensive
 *  commands chip the nearest enemy; movement relocates the player. */
function applyAction(from: TowerSession, action: TowerActionInput): TowerSession {
    const actors = from.actors.map((actor) => ({ ...actor }));
    if(action.type === 'disrupt' && from.towerTactics) return {...from,actors,activeAp:from.activeAp-40,actionsThisTurn:from.actionsThisTurn+1,bossStrike:undefined,towerTactics:{...from.towerTactics,telegraph:undefined,disruptedPylons:[action.tile]},map:{...from.map,features:from.map.features?.map(feature=>feature.kind==='pylon'&&feature.tiles[0]===action.tile?{...feature,percent:0,label:'Disrupted pylon'}:feature)},log:[...from.log,'Rill disrupts the pylon.']};
    if (action.type === "move" || action.type === "dash") {
        const me = actors.find((a) => a.id === "sq-0");
        if (me) me.pos = action.tile;
    }
    const targetId = "targetId" in action ? action.targetId : undefined;
    const victim = actors.find((a) => a.id === targetId) ?? actors.find((a) => a.side === "enemy");
    if (victim && (action.type === "attack" || action.type === "jutsu" || action.type === "weapon")) {
        victim.hp = Math.max(0, victim.hp - 140);
    }
    return advanceTurn({ ...from, actors, log: [...from.log, describe(action)].slice(-40) });
}

/** Mirror the engine's plate authoring (api/towers/_engine.ts towerActionVfx)
 *  closely enough to exercise the client renderer: an actor-anchored burst for
 *  offensive commands, a tile-anchored one for movement. */
function harnessVfx(action: TowerActionInput, victimId?: string): TowerSession["vfx"] {
    // ?plate=<key> previews a squad-strike / board-rule plate (squadSoak, ruleSwap, ...) on any command.
    const plate = previewParams.get("plate");
    if (plate && previewParams.has("area")) {
        // &area=1: across a radius-2 circle, the way a soak or a storm release lands.
        const pos = current.actors.find((a) => a.id === victimId)?.pos ?? 0;
        const W = current.map.width;
        const tiles = Array.from({ length: W * current.map.height }, (_, t) => t).filter((t) => towerHexDistance(t, pos, W) <= 2);
        return [{ key: plate, anchor: "area", tiles }];
    }
    if (plate) return victimId ? [{ key: plate, target: victimId, anchor: "target" }] : [];
    if (action.type === "move" || action.type === "dash") {
        return [{ key: "move", anchor: "tile", tiles: [action.tile] }];
    }
    if (action.type === "attack" || action.type === "weapon") {
        return victimId ? [{ key: "impact", target: victimId, anchor: "target" }] : [];
    }
    if (action.type === "jutsu") {
        // Stand in for an elemental AOE so the tile-spread path renders too.
        return victimId ? [{ key: "fire60", target: victimId, anchor: "area", tiles: [at(9, 4), at(10, 3), at(9, 5)] }] : [];
    }
    return [];
}

const harnessActionFn = async (
    _runId: string,
    _playerName: string,
    action: TowerActionInput,
): Promise<TowerActionResponse> => {
    if (previewParams.has("reject")) return { applied: false, reason: "Not enough AP for this action.", session: current, currentVersion: current.actionVersion ?? version };
    version += 1;
    const victimId = "targetId" in action && action.targetId
        ? action.targetId
        : current.actors.find((a) => a.side === "enemy")?.id;
    current = {
        ...applyAction(current, action),
        actionVersion: version,
        vfx: harnessVfx(action, victimId),
        vfxSeq: version,
    };
    return { applied: true, session: current, currentVersion: version, actionVersion: version };
};

/** Polls and the on-mount reconcile both read back the same authored session,
 *  so a refresh never rolls the board backwards mid-inspection. */
const harnessStateFn = async (): Promise<TowerSession> => current;
let settlementAttempts = 0;
const harnessSettleFn = async () => {
    if (previewParams.has("settle-error") && settlementAttempts++ === 0) throw new Error("Preview settlement connection interrupted.");
    return {};
};

function TowerPreview() {
    useViewportContract();
    return live
        ? <BattleTowerFight
            variant={variant}
            pvpContextLabel={previewParams.get("context") ?? undefined}
            teamPvpConsumables={previewParams.has("consumables")}
            character={{ name: "Rill" } as never}
            runId="preview"
            initialSession={liveSession}
            onExit={() => {}}
            actionFn={harnessActionFn}
            stateFn={harnessStateFn}
            settleFn={previewParams.has("done") ? harnessSettleFn : undefined}
        />
        : <BattleTowerFight variant={variant} character={{ name: "Rill" } as never} runId="preview" initialSession={session} onExit={() => {}} stateFn={harnessStateFn} />;
}

createRoot(document.getElementById("root")!).render(<TowerPreview />);
