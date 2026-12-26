import { SKYSPLIT_BILLET_GEN, SKYSPLIT_FIELD_ASPECT, SKYSPLIT_GROUND_Y, SKYSPLIT_READY_MS, skysplitGrain, skysplitHalfLength, skysplitKnotPoint, skysplitPose, skysplitRadius,
    skysplitRingPhase, type SkysplitCut, type SkysplitFlight, type SkysplitPiece, type SkysplitSwipe } from '../../../shared/skysplit';

/**
 * Skysplit canvas. Every piece is drawn from the shared scorer's pose, so what
 * the player sees is what the server scores. The field is always 3:2 (the CSS
 * keeps it so) and one height unit is one percent of the field's height.
 * The painted sprites lie along the grain: left to right is along the log.
 */
export type SkysplitArt = { backdrop: HTMLImageElement; pieces: readonly HTMLImageElement[]; knot: HTMLImageElement;
    /** The painted effects: the launch ring, the blade trail and a strip of wood chips. */
    ring: HTMLImageElement; slash: HTMLImageElement; chips: HTMLImageElement };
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
const GONE_MS = 260, TAG_MS = 1100, TRAIL_MS = 380, SPLINTER_MS = 900;
/** The chip strip: twelve painted chips, one to a cell. */
const CHIP_COLUMNS = 6, CHIP_ROWS = 2;
/** The torn edge where a log snaps: how far it wanders along the grain, as a share of the log's length. */
const TORN_EDGE = [.035, -.03, .05, -.045, .02, -.05, .04];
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
        if (piece.state === 'splinter' && gone > 0 && ready(art.chips)) continue;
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
    // A cut across the grain snaps the piece where it was struck.
    if (ready(art.chips)) for (const cut of view.cuts) {
        const since = view.at - cut.at, piece = view.pieces.find(candidate => candidate.id === cut.pieceId);
        if (cut.result !== 'splinter' || !piece || since < 0 || since >= SPLINTER_MS) continue;
        const pose = skysplitPose(piece, launch, cut.at), long = skysplitHalfLength(piece.gen) * 2 * unit;
        const swipe = view.swipes.find(candidate => candidate.at === cut.at);
        const struck = swipe ? alongLog(px(swipe.x1), py(swipe.y1), px(swipe.x2), py(swipe.y2), px(pose.x), py(pose.y), pose.angle) : 0;
        // Reduced motion holds one still moment of the break.
        drawBreak(ctx, art, piece.gen, px(pose.x), py(pose.y), pose.angle, Math.max(-.3, Math.min(.3, struck / long)), unit, view.reduced ? .2 : since / 1000,
            view.reduced ? 1 : 1 - (since / SPLINTER_MS) ** 3);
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
    // What each cut did, named where it landed and on top of everything else.
    for (const cut of view.cuts) {
        const since = view.at - cut.at, piece = view.pieces.find(candidate => candidate.id === cut.pieceId);
        if (!piece || since < 0 || since >= TAG_MS) continue;
        const pose = skysplitPose(piece, launch, cut.at), word = TAG[cut.result];
        ctx.save();
        ctx.globalAlpha = view.reduced ? 1 : 1 - (since / TAG_MS) ** 2;
        ctx.font = `600 ${Math.max(11, Math.round(height / 26))}px Georgia, serif`;
        ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(12, 14, 10, .85)';
        const half = ctx.measureText(word).width / 2;
        // A blade across the grain runs straight up through the piece, so its word stands beside the trail.
        const x = Math.min(width - half - 6, px(pose.x) + (cut.result === 'splinter' ? half + 16 : 0));
        const y = Math.max(height / 20, py(pose.y) - skysplitRadius(piece.gen) * unit - (cut.result === 'splinter' ? 16 : 8) - (view.reduced ? 0 : since / TAG_MS * 22));
        ctx.strokeText(word, x, y); ctx.fillStyle = TAG_COLOUR[cut.result]; ctx.fillText(word, x, y);
        ctx.restore();
    }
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

/** Where a swipe crosses the log, measured along the grain from the log's centre. */
function alongLog(x1: number, y1: number, x2: number, y2: number, x: number, y: number, angle: number): number {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const local = (px: number, py: number) => [(px - x) * cos + (py - y) * sin, (py - y) * cos - (px - x) * sin];
    const [ax, ay] = local(x1, y1), [bx, by] = local(x2, y2);
    return Math.abs(by - ay) < 1 ? 0 : ax + (bx - ax) * (-ay / (by - ay));
}

/** A snapped log: two torn halves tumble away while painted chips fly from the break. */
function drawBreak(ctx: CanvasRenderingContext2D, art: SkysplitArt, gen: number, x: number, y: number, angle: number, at: number, unit: number, seconds: number, alpha: number) {
    const sprite = art.pieces[Math.min(gen, art.pieces.length - 1)], long = skysplitHalfLength(gen) * 2 * unit;
    const fall = 45 * seconds * seconds * unit, breakX = at * long;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    if (ready(sprite)) for (const side of [-1, 1] as const) {
        const tall = sprite.naturalHeight * long / sprite.naturalWidth, middle = (breakX + side * long / 2) / 2;
        ctx.save();
        ctx.translate(x, y + fall); ctx.rotate(angle);
        ctx.translate(middle + side * (1 + seconds * 24) * unit, 0); ctx.rotate(side * (.1 + seconds * 1.5)); ctx.translate(-middle, 0);
        // Both halves are cut by the same torn line, so they were clearly one log.
        ctx.beginPath(); ctx.moveTo(side * long, -tall);
        TORN_EDGE.forEach((wander, step) => ctx.lineTo(breakX + wander * long, (step / (TORN_EDGE.length - 1) - .5) * tall * 1.1));
        ctx.lineTo(side * long, tall); ctx.closePath(); ctx.clip();
        ctx.drawImage(sprite, -long / 2, -tall / 2, long, tall);
        ctx.restore();
    }
    const cellW = art.chips.naturalWidth / CHIP_COLUMNS, cellH = art.chips.naturalHeight / CHIP_ROWS;
    const fromX = x + Math.cos(angle) * breakX, fromY = y + Math.sin(angle) * breakX;
    for (let chip = 0; chip < CHIP_COLUMNS * CHIP_ROWS; chip++) {
        // Fixed, uneven numbers per chip: every break looks scattered, and a redraw never jumps.
        const a = chip * .618034 % 1, b = chip * .754878 % 1, c = chip * .569840 % 1;
        const way = (chip + a * .9) / 12 * Math.PI * 2, speed = (18 + b * 44) * unit, slowed = seconds * (1 - seconds * .35);
        const chipX = fromX + Math.cos(way) * (speed * slowed + 2 * unit), chipY = fromY + Math.sin(way) * speed * slowed * .85 - 12 * unit * seconds + 62 * unit * seconds * seconds;
        const wide = long * (.17 + c * .17);
        ctx.save();
        ctx.translate(chipX, chipY); ctx.rotate(way + (a - .5) * 16 * seconds);
        ctx.drawImage(art.chips, chip % CHIP_COLUMNS * cellW, Math.floor(chip / CHIP_COLUMNS) * cellH, cellW, cellH, -wide / 2, -wide * cellH / cellW / 2, wide, wide * cellH / cellW);
        ctx.restore();
    }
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
