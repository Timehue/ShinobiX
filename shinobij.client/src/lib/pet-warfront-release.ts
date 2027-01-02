import type { Mesh, Object3D, Texture } from "three";
import { PET_ATLAS_PIVOTS } from "../generated/pet-atlas-pivots";
import { PET_CAST_SOCKETS } from "../generated/pet-cast-sockets";
import { WARFRONT_CAST_UV, WARFRONT_PART_UV } from "../generated/pet-warfront-cast";
import { petCastVertex, type PetCastAction } from "./pet-cast-sockets";
import type { WarfrontActionVisual } from "./pet-warfront-action-vfx";

/** The atlas is baked from the lighter battle skin. Use its surface indices
 * even when a full-resolution rig would choose a different vertex. */
export function warfrontAtlasSocket(id: string | undefined, frame: number, move?: PetCastAction) {
    if (!id || !Object.hasOwn(WARFRONT_CAST_UV, id)) return undefined;
    const skin = PET_CAST_SOCKETS[id]?.[1];
    if (skin && move) {
        const part = petCastVertex(skin, move);
        if (part !== skin[1]) return WARFRONT_PART_UV[id]?.[part]?.[frame];
    }
    return WARFRONT_CAST_UV[id][frame];
}

const centre: readonly [number, number] = [.5, .82];

export function warfrontAtlasPivot(id?: string) {
    return id && Object.hasOwn(PET_ATLAS_PIVOTS, id) ? PET_ATLAS_PIVOTS[id] : centre;
}

/** The backing plane faces the camera. Rotate its offset too, so looking
 * down from the stands cannot lift the feet off the formation mark. */
export function placeBattleAtlas(
    plane: Mesh, texture: Texture, socket: Object3D | null,
    id: string | undefined, frame: number, sign: number, move?: PetCastAction,
) {
    texture.repeat.set(sign / 4, .25);
    texture.offset.set((frame % 4 + Number(sign < 0)) / 4, (3 - (frame >> 2)) / 4);
    const [u, v] = warfrontAtlasPivot(id);
    plane.position.set((.5 - u) * sign * plane.scale.x, (v - .5) * plane.scale.y, 0)
        .applyQuaternion(plane.quaternion);
    // Held poses can cast from different limbs, even on the same cell.
    const uv = warfrontAtlasSocket(id, frame, move);
    if (socket && uv != null) socket.position.set(((uv & 255) / 255 - .5) * sign, (uv >>> 8) / 255 - .5, 0);
}

export type WarfrontCanvasPose = {
    visualId: string | undefined;
    atlasFrame: number;
    x: number;
    footY: number;
    baseSize: number;
    facing: number;
    scaleX: number;
    scaleY: number;
    roll: number;
};

/** Apply the same ground pivot, mirroring and card transform as drawImage.
 * The release UV points up. The resting pivot is measured from the top. */
export function warfrontCanvasSocket(body: WarfrontCanvasPose, move?: PetCastAction) {
    const uv = warfrontAtlasSocket(body.visualId, body.atlasFrame, move);
    const u = uv == null ? .5 : (uv & 255) / 255;
    const v = uv == null ? .5 : (uv >>> 8) / 255;
    const [footX, footY] = warfrontAtlasPivot(body.visualId);
    const x = (footX - u) * body.facing * body.scaleX * body.baseSize;
    const y = (1 - footY - v) * body.scaleY * body.baseSize;
    const cos = Math.cos(body.roll), sin = Math.sin(body.roll);
    return { x: body.x + x * cos - y * sin, y: body.footY + x * sin + y * cos };
}

type Shot = Pick<WarfrontActionVisual, "start" | "contact" | "technique">;

/** Hold the origin of a detached shot in court space. A physical attack
 * follows the moving limb until contact. Replays and resizes resample it. */
export function createWarfrontCanvasReleases() {
    let releases = new WeakMap<Shot, { x: number; y: number }>();
    let lastTick = -1, lastWidth = 0, lastHeight = 0;
    return (body: WarfrontCanvasPose, shot: Shot | undefined, tick: number, width: number, height: number) => {
        if (tick < lastTick || width !== lastWidth || height !== lastHeight) {
            releases = new WeakMap();
        }
        lastTick = tick;
        lastWidth = width;
        lastHeight = height;
        const held = shot && releases.get(shot);
        if (held) return held;
        const point = warfrontCanvasSocket(body, shot?.technique);
        if (shot && tick >= (shot.technique.delivery === "melee" ? shot.contact : shot.start)) {
            releases.set(shot, point);
        }
        return point;
    };
}
