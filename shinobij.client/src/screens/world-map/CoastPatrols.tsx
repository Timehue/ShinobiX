import { worldFootOrder } from "../../lib/world-foot-order";
import { postRhythm } from "../../lib/npc-rest";
import { useNpcLook } from "../../lib/npc-looks";
import { Modal } from "../../components/ui/Modal";
import { coastRegionOf } from "../../../../shared/world-maps";
import { useContext, useMemo, useState } from "react";
import { WorldCrossing } from "../../lib/world-player-position";
import { PostGesture } from "../../components/PostGesture";
import type { CoastDuty } from "./coast-duty";
import { WorldStandingFigure } from "../../components/WorldStandingFigure";
import { SectorModelFigure } from "../../components/SectorModelFigure";
import { restoreLandscapePose, roomModelDetail } from "./room-model-detail";
import { ROOM_MODEL_SCALE, useCoastFigure } from "./CoastModelScale";
import { WORLD_FIGURE_SCALE } from "../../lib/sector-marker";
import { requestAiFight } from "../../lib/ai-fight-request";
import { NpcQuestMarker } from "../../components/NpcQuestMarker";
import type { NpcMarker } from "../../lib/npc-quest-marker";
import bandit from "../../assets/wanderers/bandit-3.webp";
import fox from "../../assets/coliseum/demo-emberfox.webp";
import shade from "../../assets/wanderers/riftspawn.webp";
import { centre, coastPatrolRoutes, coastRoutine, patrolCircuit } from "./coast-grid";
import { useCoastRead, type Patrol, type Patrols } from "./coast-service";

const portraits: Record<string, string> = { "ambush-bandit-3": bandit, "ember-fox": fox, riftspawn: shade,
    "hollow-hound": "/hollow-gate/hollow-hound-idle.webp", "underground-patrol": "/underground/wanderer-patrol-v1.webp",
    "underground-bandit": "/underground/wanderer-bandit-v1.webp", "underground-night-ninja": "/underground/wanderer-night-ninja-v1.webp" };

/**
 * One figure on the board, drawn with a world model: a patrol to challenge, or
 * a keeper or boss the player's quests put there (`coast.figures` in the quest
 * list, api/quests/_coast-presence.ts). What choosing it does is the caller's.
 */
export function CoastFigure({ tile, feet, seatedArt, playerTile, mask, round, patrol = false, scale = WORLD_FIGURE_SCALE, model: preferred, label, disabled, pick, image, speakingTile, marker, prop, duty, worker = false }: { worker?: boolean; playerTile?: number; duty?: CoastDuty; round?: number[]; prop?: { kind: string; done: boolean }; marker?: NpcMarker; tile: number; mask?: readonly string[]; patrol?: boolean; feet?: [number, number]; seatedArt?: string; scale?: number; model: string; label: string; disabled: boolean; pick: () => void; image?: string; speakingTile?: number }) {
    const model = useNpcLook(preferred + "/" + tile + "/" + label, label, preferred, seatedArt || preferred.startsWith("cinderhold-") ? 0 : marker ? 1 : patrol ? 4 : 2);
    const rhythm = postRhythm(label);
    const crossing = useContext(WorldCrossing);
    const motion = useMemo(() => round ? patrolCircuit(tile, round) : mask && !seatedArt ? coastRoutine(mask, tile, patrol, speakingTile) : undefined, [mask, tile, patrol, seatedArt, speakingTile, round]);
    const { anchor: button, figure, base } = useCoastFigure<HTMLButtonElement>(scale, tile, motion, "walk", !patrol, feet);
    const detail = !seatedArt && feet && scale === ROOM_MODEL_SCALE ? roomModelDetail(model) : undefined;
    const closeUp = seatedArt && model === "gambler" ? model :
        detail && (model === "merchant" || model === "tracker") ? model : undefined;
    return <>
        {prop && <span aria-hidden="true" className="coast-station"
            style={{ ...centre(tile), "--station-depth": worldFootOrder((Math.floor(tile / 12) + .5) / 12) - 1 } as React.CSSProperties}>
            <span className={"coast-work-prop prop-" + prop.kind + (prop.done ? " is-finished" : "")} />
        </span>}
        <button type="button" data-npc-look={model} ref={button} className={"coast-site coast-patrol" + (feet ? " stairs-person" : "") + (seatedArt ? " stairs-seated" : "")} style={{ ...(feet ? { left: feet[0] + "%", top: feet[1] + "%" } : centre(tile)), "--post-cycle": rhythm.period + "ms", "--post-offset": -rhythm.offset + "ms" } as React.CSSProperties} disabled={disabled}
            inert={crossing && worker} aria-label={label} title={label} onKeyDown={event => event.stopPropagation()}
            onPointerDown={event => { if (event.isPrimary) event.currentTarget.setPointerCapture(event.pointerId); }}
            onClick={event => { event.stopPropagation(); pick(); }}>
            {feet && (seatedArt || (image && model === preferred)) ? <img className="sector-avatar-sprite" src={seatedArt ?? detail?.src ?? image} alt=""
                onError={event => restoreLandscapePose(event.currentTarget, detail, image)} /> : <WorldStandingFigure kind={model} className="sector-avatar-sprite" />}
            {(!seatedArt || closeUp) && <PostGesture kind={model} id={preferred + "/" + tile} job={duty?.job ?? prop?.kind ?? preferred}
                closeUp={closeUp} playerTile={playerTile}
                leader={duty?.leader} hostile={patrol || duty?.hostile} reception={duty?.reception} group={duty?.group}
                route={motion} workTile={tile} finished={prop?.done} />}
            {base && !seatedArt && <SectorModelFigure idleAtPost postId={label} ref={figure} kind={model} artBase={base} frontIdleDetail={detail} />}
            {model.startsWith("cinderhold-") && <span className="coast-chief-name" aria-hidden="true">{label.split(",")[0]}</span>}
            {marker && <NpcQuestMarker marker={marker} />}
        </button>
    </>;
}
function PatrolFigure({ patrol, sector, mask, disabled, notify }: { mask: readonly string[]; patrol: Patrol; sector: number; disabled: boolean; notify: (s: string) => void }) {
    const [inspection, setInspection] = useState<"look" | "observed" | null>(null);
    const region = coastRegionOf(sector) - 1;
    const clue = (patrol.beast ? [
        "Salt-stiff pawprints lead inland from Needle Shoal (104).",
        "Wet prints follow the brackish pools near Sounding Ledge (117).",
        "Grit has settled in the older tracks at Antlerwash Ford (121).",
        "Look for tiny scales beside the open water at Tilted Tarn (135).",
        "A narrow runnel feeds the root pool in sector 145.",
    ] : [
        "The trail connects the fishing ground in 104 to the seam in 103.",
        "A lead line hangs at Sounding Ledge in 117. Skiffs use the quay in 116.",
        "Binding fibre grows in the thorn brake in 125.",
        "A courier sights along the dispatch cairn in 140.",
        "The field workshop in 144 keeps samples from the silver outcrop in 143.",
    ])[region];
    function challenge() {
        setInspection(null);
        const started = requestAiFight({
            opponentId: patrol.id, opponentLevel: patrol.level, opponentName: patrol.name,
            enemyAvatar: portraits[patrol.model], battleKind: "world", returnScreen: "worldMap", sector,
            worldEncounter: { kind: "coast-patrol", sourceId: patrol.id, sector },
        });
        if (!started) notify("The fight could not start. Try again.");
    }
    return <><CoastFigure patrol round={patrol.round} mask={mask} tile={patrol.tile} model={patrol.model} label={"Inspect " + patrol.name + " · Level " + patrol.level} disabled={disabled} pick={() => setInspection("look")} />
        <Modal open={inspection !== null} title={patrol.name} onClose={() => setInspection(null)}>
            <p>Level {patrol.level} · {patrol.beast ? "Following a scent along the trail." : patrol.name.startsWith("Masterless") ? "Waiting at a post with no orders." : patrol.name.startsWith("Holdout") ? "Watching the trail from cover." : "Checking the trail for travelers."}</p>
            {inspection === "observed" && <p role="status">{clue}</p>}
            <button type="button" onClick={() => setInspection("observed")}>Observe</button>
            <button type="button" onClick={challenge}>Challenge</button>
            <button type="button" onClick={() => setInspection(null)}>Leave</button>
        </Modal></>;
}
export function CoastPatrols({ sector, mask, disabled, notify }: { mask: readonly string[]; sector: number; disabled: boolean; notify: (s: string) => void }) {
    const [attempt, retry] = useState(0);
    const { data, error } = useCoastRead<Patrols>("patrols", attempt);
    const patrols = useMemo(() => coastPatrolRoutes(mask, data?.patrols ?? []), [mask, data]);
    if (error || (data && data.sector !== sector)) return <button type="button" className="coast-patrol-retry" onClick={event => {
        event.stopPropagation(); retry(value => value + 1);
    }}>{error || "Patrols are still checking this sector."} Retry</button>;
    return patrols.filter(p => !p.beaten).map(p => <PatrolFigure mask={mask} key={p.id} patrol={p} sector={sector} disabled={disabled} notify={notify} />);
}

