import { SKYSPLIT_BILLET_GEN, SKYSPLIT_FIELD_ASPECT, SKYSPLIT_GROUND_Y, SKYSPLIT_READY_MS, skysplitGrain, skysplitHalfLength, skysplitKnotPoint, skysplitPose, skysplitRadius,
    skysplitRingPhase, type SkysplitCut, type SkysplitFlight, type SkysplitPiece, type SkysplitSwipe } from '../../../shared/skysplit';

/**
 * Skysplit canvas. Every piece is drawn from the shared scorer's pose, so what
 * the player sees is what the server scores. The field is always 3:2 (the CSS
 * keeps it so) and one height unit is one percent of the field's height.
 * The painted sprites lie along the grain: left to right is along the log.
 */
export type SkysplitArt = { backdrop: HTMLImageElement; pieces: readonly HTMLImageElement[]; knot: HTMLImageElement;
    /** The painted effects: the launch ring, the blade trail and a log bursting apart. */
    ring: HTMLImageElement; slash: HTMLImageElement; splinters: HTMLImageElement };
export type SkysplitTrail = { x1: number; y1: number; x2: number; y2: number };
export type SkysplitView = {
    seed: number; at: number; launch?: SkysplitFlight; pieces: readonly SkysplitPiece[]; cuts: readonly SkysplitCut[]; swipes: readonly SkysplitSwipe[];
    /** The in-progress drag, in field percent. */
    trail?: SkysplitTrail | null;
    /** The piece the Cut button will strike, and the level line it cuts along. */
    guide?: { pieceId: number; line: SkysplitTrail } | null;
    reduced: boolean;
};

const TAG: Record<SkysplitCut['result'], string> = { split: 'Split', splinter: 'Splintered', glance: 'Knot' };
const TAG_COLOUR: Record<SkysplitCut['result'], string> = { split: '#f6dc8a', splinter: '#f08f7c', glance: '#d8d2c0' };
const GONE_MS = 260, TAG_MS = 1100, TRAIL_MS = 380, SPLINTER_MS = 760;
/** Where the painted ring's band runs, as a share of half the sprite's width. */
const RING_BAND = .877;

function ready(image: HTMLImageElement | undefined): image is HTMLImageElement {
    return Boolean(image && image.complete && image.naturalWidth > 0);
}

export function drawSkysplit(ctx: CanvasRenderingContext2D, width: number, height: number, art: SkysplitArt, view: SkysplitView) {
    const px = (x: number) => x / 100 * width, py = (y: number) => y / 100 * height, unit = height / 100;
    ctx.clearRect(0, 0, width, height);
    if (ready(art.backdrop)) ctx.drawImage(art.backdrop, 0, 0, width, height);
    else { ctx.fillStyle = '#3f5240'; ctx.fillRect(0, 0, width, height); }

    const launch = view.launch;
    if (!launch) {
        // The log waits on the stump while the ring closes on it.
        drawPiece(ctx, art, 0, px(50), py(SKYSPLIT_GROUND_Y) - skysplitRadius(0) * unit, 0, unit, 1);
        if (view.at >= SKYSPLIT_READY_MS) drawRing(ctx, px(50), py(SKYSPLIT_GROUND_Y) - skysplitRadius(0) * unit, unit, skysplitRingPhase(view.seed, view.at), art.ring, view.reduced ? 0 : view.at / 1400);
        return;
    }
    for (const piece of view.pieces) {
        const gone = piece.endedAt === undefined ? 0 : view.at - piece.endedAt;
        // A cut piece is replaced by its halves (or its splinters) almost at once.
        if (piece.endedAt !== undefined && (view.reduced || gone >= GONE_MS)) continue;
        if (piece.state === 'splinter' && gone > 0 && ready(art.splinters)) continue;
        const pose = skysplitPose(piece, launch, view.at), x = px(pose.x), y = py(pose.y);
        const alpha = piece.endedAt === undefined ? 1 : 1 - gone / GONE_MS;
        // A soft shadow on the ground under whatever is in the air.
        const drop = (SKYSPLIT_GROUND_Y - pose.y) / 80;
        ctx.save();
        ctx.globalAlpha = alpha * Math.max(.08, .32 - drop * .24);
        ctx.fillStyle = '#0d0b06';
        ctx.beginPath(); ctx.ellipse(x, py(SKYSPLIT_GROUND_Y) + 3, skysplitHalfLength(piece.gen) * unit * (.55 + drop * .25), 3 + unit, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        drawPiece(ctx, art, piece.gen, x, y, pose.angle, unit, alpha);
        if (piece.state !== 'whole' || piece.gen >= SKYSPLIT_BILLET_GEN) continue;
        // The grain: the pale line a clean cut follows.
        const grain = skysplitGrain(piece, launch, view.at), chosen = view.guide?.pieceId === piece.id;
        line(ctx, 'rgba(255, 244, 210, .28)', chosen ? 9 : 6, px(grain.x1), py(grain.y1), px(grain.x2), py(grain.y2), 1);
        line(ctx, chosen ? '#fff3c4' : 'rgba(255, 244, 214, .92)', 2, px(grain.x1), py(grain.y1), px(grain.x2), py(grain.y2), 1, [9, 5]);
        const knot = skysplitKnotPoint(piece, launch, view.at);
        if (knot) {
            const size = skysplitRadius(piece.gen) * unit * 1.05;
            if (ready(art.knot)) { ctx.save(); ctx.translate(px(knot.x), py(knot.y)); ctx.rotate(pose.angle); ctx.drawImage(art.knot, -size / 2, -size / 2, size, size); ctx.restore(); }
            else { ctx.save(); ctx.fillStyle = '#2a1a0e'; ctx.beginPath(); ctx.arc(px(knot.x), py(knot.y), size * .4, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
        }
    }
    const guide = view.guide?.line;
    if (guide) line(ctx, 'rgba(255, 236, 170, .9)', 1.5, px(guide.x1), py(guide.y1), px(guide.x2), py(guide.y2), 1, [6, 6]);
    // A cut across the grain bursts the piece where it was struck.
    if (ready(art.splinters)) for (const cut of view.cuts) {
        const since = view.at - cut.at, piece = view.pieces.find(candidate => candidate.id === cut.pieceId);
        if (cut.result !== 'splinter' || !piece || since < 0 || since >= SPLINTER_MS) continue;
        const pose = skysplitPose(piece, launch, cut.at), spent = view.reduced ? 0 : since / SPLINTER_MS;
        const long = skysplitHalfLength(piece.gen) * 2 * unit * (.95 + .55 * (1 - (1 - spent) ** 2));
        const tall = long * art.splinters.naturalHeight / art.splinters.naturalWidth;
        ctx.save();
        ctx.globalAlpha = 1 - spent ** 3;
        ctx.translate(px(pose.x), py(pose.y) + spent * spent * 9 * unit); ctx.rotate(pose.angle);
        ctx.drawImage(art.splinters, -long / 2, -tall / 2, long, tall);
        ctx.restore();
    }
    // What each cut did, named where it landed.
    for (const cut of view.cuts) {
        const since = view.at - cut.at, piece = view.pieces.find(candidate => candidate.id === cut.pieceId);
        if (!piece || since < 0 || since >= TAG_MS) continue;
        const pose = skysplitPose(piece, launch, cut.at);
        ctx.save();
        ctx.globalAlpha = view.reduced ? 1 : 1 - since / TAG_MS;
        ctx.font = `600 ${Math.max(11, Math.round(height / 26))}px Georgia, serif`;
        ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(12, 14, 10, .85)';
        // The word clears the piece, or the wider burst of a splintered one.
        const clear = cut.result === 'splinter' ? Math.max(skysplitRadius(piece.gen), skysplitHalfLength(piece.gen) * .78) : skysplitRadius(piece.gen);
        const y = py(pose.y) - clear * unit - 8 - (view.reduced ? 0 : since / TAG_MS * 22);
        ctx.strokeText(TAG[cut.result], px(pose.x), y); ctx.fillStyle = TAG_COLOUR[cut.result]; ctx.fillText(TAG[cut.result], px(pose.x), y);
        ctx.restore();
    }
    // Finished swipes flash as a blade arc; the live drag shows where it will cut.
    for (const swipe of view.swipes) {
        const since = view.at - swipe.at, alpha = view.reduced ? .9 : 1 - since / TRAIL_MS;
        if (since < 0 || since >= TRAIL_MS) continue;
        if (ready(art.slash)) drawSlash(ctx, art.slash, px(swipe.x1), py(swipe.y1), px(swipe.x2), py(swipe.y2), alpha);
        else for (const [style, wide] of [['rgba(255, 236, 180, .5)', 10], ['#fffaf0', 2.5]] as const)
            line(ctx, style, wide, px(swipe.x1), py(swipe.y1), px(swipe.x2), py(swipe.y2), alpha);
    }
    if (view.trail && ready(art.slash)) drawSlash(ctx, art.slash, px(view.trail.x1), py(view.trail.y1), px(view.trail.x2), py(view.trail.y2), .5);
    else if (view.trail) line(ctx, 'rgba(255, 244, 214, .6)', 2, px(view.trail.x1), py(view.trail.y1), px(view.trail.x2), py(view.trail.y2), 1, [4, 5]);
}

/** One painted piece, centred and turned to its grain. */
function drawPiece(ctx: CanvasRenderingContext2D, art: SkysplitArt, gen: number, x: number, y: number, angle: number, unit: number, alpha: number) {
    const sprite = art.pieces[Math.min(gen, art.pieces.length - 1)];
    const long = skysplitHalfLength(gen) * 2 * unit, thick = skysplitRadius(gen) * 2 * unit;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(x, y); ctx.rotate(angle);
    if (ready(sprite)) {
        // The sprite keeps its own proportions; its length is the piece's length.
        const tall = sprite.naturalHeight * long / sprite.naturalWidth;
        ctx.drawImage(sprite, -long / 2, -tall / 2, long, tall);
    } else { ctx.fillStyle = '#7a5433'; ctx.fillRect(-long / 2, -thick / 2, long, thick); }
    ctx.restore();
}

/** The painted blade trail, stretched from where the swipe began to where it ended. */
function drawSlash(ctx: CanvasRenderingContext2D, slash: HTMLImageElement, x1: number, y1: number, x2: number, y2: number, alpha: number) {
    const long = Math.hypot(x2 - x1, y2 - y1) * 1.08;
    if (long < 4) return;
    // A long swipe keeps a slim blade instead of growing thick with its length.
    const tall = Math.min(long * slash.naturalHeight / slash.naturalWidth, 34);
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate((x1 + x2) / 2, (y1 + y2) / 2); ctx.rotate(Math.atan2(y2 - y1, x2 - x1));
    ctx.drawImage(slash, -long / 2, -tall / 2, long, tall);
    ctx.restore();
}

/** The launch ring: it closes on the mark, and the launch is cleanest as the two meet. */
function drawRing(ctx: CanvasRenderingContext2D, x: number, y: number, unit: number, phase: number, ring: HTMLImageElement, turn: number) {
    const mark = 9 * unit, outer = mark + phase * 26 * unit * SKYSPLIT_FIELD_ASPECT / 1.5;
    ctx.save();
    if (ready(ring)) {
        ctx.translate(x, y);
        // The still, faint ring is the mark; the bright one turns as it closes on it.
        for (const [radius, alpha, angle] of [[mark, .6, 0], [outer, 1, turn]] as const) {
            const half = radius / RING_BAND;
            ctx.save(); ctx.globalAlpha = alpha; ctx.rotate(angle); ctx.drawImage(ring, -half, -half, half * 2, half * 2); ctx.restore();
        }
        ctx.restore();
        return;
    }
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(246, 226, 160, .55)'; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.arc(x, y, mark, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]); ctx.lineWidth = 3; ctx.strokeStyle = phase < .12 ? '#fff3c4' : '#f4d47c';
    ctx.shadowColor = 'rgba(255, 220, 130, .8)'; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(x, y, outer, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
}

function line(ctx: CanvasRenderingContext2D, style: string, width: number, x1: number, y1: number, x2: number, y2: number, alpha: number, dash: number[] = []) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha); ctx.lineCap = 'round'; ctx.setLineDash(dash);
    ctx.strokeStyle = style; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.restore();
}
