/*
 * DEV-ONLY Hollow Gate preview harness (hgpreview.html) — mounts the shrine
 * view with a generated floor and a minimal stub character so the dungeon
 * renderer (camera / walls / fog / click-to-walk / avatar / minimap) can be
 * eyeballed without logging in and spending a Hollow Gate Key. Movement here
 * is geometry-only (walls block, tiles reveal, descend regenerates a floor —
 * no battles, no torch/threat economy): it exercises the RENDERER, not the
 * run loop. Not part of the player bundle (its own Vite HTML entry, like
 * petvfx.html).
 */
import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./styles/signed-in";
import "./hgpreview.css";
import { HollowGateShrineView } from "./features/hollowGate/HollowGateShrineView";
import { useHollowGateWalk } from "./features/hollowGate/use-hollow-gate-walk";
import { generateHollowGateShrineRun } from "./lib/hollow-gate-dungeon";
import { markHollowGateSeen } from "./lib/hollow-gate-path";
import { projectHollowGateMovement } from "./lib/hollow-gate-movement-projection";
import type { Character, HollowGateShrineRun, HollowGateVariant } from "./types/character";

const stubCharacter = {
    name: "Kalam",
    avatarImage: undefined,
    pets: [],
    activePetId: null,
    hp: 840, maxHp: 1000,
    hollowShards: 42,
    inventory: [],
} as unknown as Character;

// Hydrate the shrine art from the LIVE shared-image store (reference URLs, the
// same /api/img form the real client uses) so the harness shows the dungeon
// fully dressed. The ids-list fetch needs CORS (only localhost:5173 is
// allowlisted), so on other dev ports we fall back to a snapshot of the live
// key list (audited 2026-07-09) — /api/img itself needs no CORS. Fully
// offline, everything falls through to the CSS look.
const LIVE_SERVER = "https://shinobijourney.com";
const SHRINE_KEY_SNAPSHOT = [
    "shrine:hidden-chamber-background", "shrine:hollow-gate-background",
    "shrine:icon-battle-1", "shrine:icon-battle-2", "shrine:icon-battle-3", "shrine:icon-battle-4",
    "shrine:icon-boss-1", "shrine:icon-boss-2",
    "shrine:icon-chest-1", "shrine:icon-chest-2", "shrine:icon-chest-3", "shrine:icon-chest-4",
    "shrine:icon-deco-1", "shrine:icon-deco-2", "shrine:icon-deco-3", "shrine:icon-deco-4",
    "shrine:icon-deco-5", "shrine:icon-deco-6", "shrine:icon-deco-7", "shrine:icon-deco-8",
    "shrine:icon-descend", "shrine:icon-descend-1",
    "shrine:icon-elite-1", "shrine:icon-elite-2", "shrine:icon-elite-3", "shrine:icon-elite-4",
    "shrine:icon-exit", "shrine:icon-exit-1", "shrine:icon-locked-1", "shrine:icon-locked-2",
    "shrine:icon-npc-1", "shrine:icon-npc-2", "shrine:icon-npc-3",
    "shrine:icon-pet-1", "shrine:icon-pet-2", "shrine:icon-pet-3",
    "shrine:icon-shardvein-1", "shrine:icon-shardvein-2", "shrine:icon-shrine-1", "shrine:icon-shrine-2",
    "shrine:icon-story-1", "shrine:icon-story-2", "shrine:icon-trap-1", "shrine:icon-trap-2",
    "shrine:icon-trap-3", "shrine:icon-trap-4", "shrine:icon-wall",
    ...["crypt", "ember", "sanctum", "ruins"].flatMap(t =>
        ["corridor", "deco-1", "deco-2", "door", "floor", "wall", "wall-face"].map(r => `shrine:icon-theme-${t}-${r}`)),
    "shrine:intro-1", "shrine:intro-2", "shrine:intro-3",
    "shrine:tile-ancient-chest", "shrine:tile-corridor-floor", "shrine:tile-corridor-floor-0",
    "shrine:tile-corridor-floor-1", "shrine:tile-corrupted-shinobi", "shrine:tile-door",
    "shrine:tile-hollow-beast", "shrine:tile-pet-encounter",
    "shrine:tile-room-floor", "shrine:tile-room-floor-0", "shrine:tile-room-floor-1", "shrine:tile-room-floor-2",
    "shrine:tile-sealed-door", "shrine:tile-shrine-keeper", "shrine:tile-story", "shrine:tile-tile-game",
    "shrine:tile-trap", "shrine:tile-wall", "shrine:tile-wall-0", "shrine:tile-wall-1", "shrine:tile-wall-2",
    "shrine:tile-wall-face",
];

function Harness() {
    // ?floor=N&seed=S draws a repeatable seeded floor for QA.
    const params = new URLSearchParams(location.search);
    const [floorNum, setFloorNum] = useState(() => Math.max(1, Math.min(5, Number(params.get("floor")) || 1)));
    // ?rift=<id> previews a quest rift's floor (its id starts with "rift-").
    const riftId = params.get("rift");
    const riftVariant: HollowGateVariant | undefined = riftId ? { id: riftId.startsWith("rift-") ? riftId : `rift-${riftId}`, label: "Preview Rift", maxFloor: 3, bossName: "Rift Guardian" } : undefined;
    // ?layout=bsp previews a floor sealed on the old 25x17 board (no prefab record).
    const [run, setRun] = useState<HollowGateShrineRun>(() => params.get("layout") === "bsp"
        ? generateHollowGateShrineRun(floorNum, riftVariant, params.get("seed") ?? "bsp-preview", false, false, "bsp", { width: 25, height: 17 })
        : generateHollowGateShrineRun(floorNum, riftVariant, params.get("seed") ?? undefined));
    const [log, setLog] = useState<string[]>(["Preview harness — movement is geometry-only."]);
    const runRef = useRef(run);
    useLayoutEffect(() => { runRef.current = run; }, [run]);
    const [sharedImages, setSharedImages] = useState<Record<string, string>>({});
    const pushLog = (line: string) => setLog(prev => [line, ...prev].slice(0, 30));
    useEffect(() => {
        let alive = true;
        const apply = (ids: string[]) => {
            if (!alive || !Array.isArray(ids) || ids.length === 0) return;
            const map: Record<string, string> = {};
            for (const id of ids) map[id] = `${LIVE_SERVER}/api/img?id=${encodeURIComponent(id)}`;
            setSharedImages(map);
        };
        fetch(`${LIVE_SERVER}/api/images?cat=shrine&ids=1`)
            .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
            .then(apply)
            .catch(() => apply(SHRINE_KEY_SNAPSHOT));   // CORS-blocked port / list hiccup
        return () => { alive = false; };
    }, []);

    // The real movement rules (walls, secret passages, arena fissures, wing
    // seals) with no server step: no events or economy — renderer test only.
    function moveStep(dx: number, dy: number) {
        const projected = projectHollowGateMovement(run, dx, dy);
        if (!projected) return;
        if (projected.effect.wallBump) { if (projected.effect.blockMessage) pushLog(projected.effect.blockMessage); return; }
        if (projected.effect.secretFound) pushLog("The cracked wall gives way under your shoulder. A hidden passage opens.");
        const idx = projected.nextRun.playerY * run.width + projected.nextRun.playerX;
        const tiles = projected.nextRun.tiles.slice();
        tiles[idx] = { ...tiles[idx], resolved: tiles[idx].kind === "boss" ? tiles[idx].resolved : true };
        setRun({ ...projected.nextRun, tiles });
    }
    const { walkTo, walkTarget } = useHollowGateWalk({ active: true, run, blocked: false, moveStep });
    // Dev probe for driving/verifying the harness from the browser console:
    // `__hg.teleport(index)` stands the player on a tile (QA screenshots).
    useEffect(() => {
        (window as unknown as Record<string, unknown>).__hg = { run, walkTo, walkTarget,
            teleport: (index: number) => setRun(prev => markHollowGateSeen({ ...prev, playerX: index % prev.width, playerY: Math.floor(index / prev.width) })),
            // QA only: remember the whole floor, to review a layout at a glance.
            revealAll: () => setRun(prev => ({ ...prev, tiles: prev.tiles.map(t => ({ ...t, seen: true })) })) };
    });

    // Regenerate floors from the toolbar to eyeball generator variety.
    function regen(floor: number, variant?: HollowGateVariant) {
        setFloorNum(floor);
        setRun(generateHollowGateShrineRun(floor, variant));
        pushLog(variant ? `Generated ${variant.label ?? variant.id} floor ${floor}.` : `Generated floor ${floor}.`);
    }
    // Event-variant previews: a 1-floor boss gauntlet and a 3-floor compact gate.
    const EVENT_SOLO: HollowGateVariant = { id: "preview-solo", label: "Oni Gauntlet", maxFloor: 1, width: 19, height: 13, bossName: "Festival Oni" };
    const EVENT_TRIO: HollowGateVariant = { id: "preview-trio", label: "Festival Gate", maxFloor: 3, width: 19, height: 13, bossName: "Festival Oni" };

    return (
        <div className="hg-preview">
            <nav aria-label="Hollow Gate preview">
                <strong>Hollow Gate</strong>
                {[1, 2, 3, 4, 5].map(f => (
                    <button key={f} onClick={() => regen(f)} aria-pressed={f === floorNum && !run.variant}>
                        Floor {f}
                    </button>
                ))}
                <button onClick={() => regen(1, EVENT_SOLO)} aria-pressed={run.variant?.id === EVENT_SOLO.id}>Event 1F</button>
                <button onClick={() => regen(3, EVENT_TRIO)} aria-pressed={run.variant?.id === EVENT_TRIO.id}>Event 3F</button>
                <span>Tap tiles or use WASD to walk · No combat</span>
            </nav>
            <HollowGateShrineView
                character={stubCharacter}
                currentConsumableScope={() => ({ run: runRef.current, playerName: stubCharacter.name })}
                hollowGateRun={run}
                hollowGateLog={log}
                sharedImages={sharedImages}
                hollowGateIntroPage={null}
                setHollowGateIntroPage={() => {}}
                hollowGateEvent={null}
                hollowGateHiddenChamber={null}
                moveHollowGatePlayer={moveStep}
                onTileClick={walkTo}
                walkTarget={walkTarget}
                setHollowGateRun={update => setRun(current => (typeof update === 'function' ? update(current) : update) ?? current)}
                onVersionedCharacter={() => true}
                pushHollowGateLog={pushLog}
                petEligible={false}
                onSearchHiddenChamber={() => {}}
                onTakeHiddenChamberRelic={() => {}}
                onCloseHiddenChamber={() => {}}
                exitPending={false}
                onEmergencyForfeit={() => {}}
            />
        </div>
    );
}

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <Harness />
    </StrictMode>,
);
