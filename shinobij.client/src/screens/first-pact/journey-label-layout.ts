/** Geometry is in CSS pixels relative to the field, independent of display density. */
export type Bounds = { left: number; right: number; top: number; bottom: number };
export type NameAnchor = {
    key: string; x: number; y: number; width: number; height: number; priority: number; owner?: Bounds;
};
export type Offset = { dx: number; dy: number };

export const edge = 6;
export const gap = 4;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const collides = (box: Bounds, other: Bounds, space: number) =>
    box.left < other.right + space && box.right > other.left - space &&
    box.top < other.bottom + space && box.bottom > other.top - space;

export function inside(box: Bounds, x: number, y: number) {
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

/** Use the same rectangle for drawing the inset map and excluding names and taps. */
export function minimapBounds(width: number, columns: number, rows: number, height = Infinity): Bounds {
    const phone = width < 600, size = Math.min(phone ? 94 : 134, height*(phone ? .2 : .34)*columns/rows);
    return {left:width-size-15, top:9, right:width-9, bottom:15+size*rows/columns};
}

function inView(item: NameAnchor, w: number, h: number) {
    if (item.width < 1 || item.width > w - 2*edge || item.height > h - 2*edge) return false;
    const body = item.owner;
    if (!body) return item.x >= 0 && item.x <= w && item.y >= -item.height && item.y <= h+item.height;
    // A sliver of a sprite at the camera edge must not produce a floating name.
    return Math.min(body.right, w) - Math.max(body.left, 0) >= Math.min(6, (body.right-body.left)/2) &&
        Math.min(body.bottom, h) - Math.max(body.top, 0) >= Math.min(10, (body.bottom-body.top)/2);
}

// Allow a small lateral correction without losing the connection to the head.
const reach = (a: NameAnchor) => Math.max(0, Math.min(24, a.width/2 - 4));

/** Share a small overlap between two adjacent names so both stay above their owners. */
function balanceRow(visible: NameAnchor[], w: number) {
    const shifts = new Map<string, Offset>();
    const row = visible.slice().sort((a,b)=>a.x-b.x || a.y-b.y || (a.key<b.key?-1:a.key>b.key?1:0));
    for (let i=1; i<row.length; i++) {
        const a=row[i-1], b=row[i];
        if (!a.owner || !b.owner || Math.abs(a.y-b.y) >= (a.height+b.height)/2+gap) continue;
        const overlap = Math.ceil(a.x + a.width/2 + 2*gap - (b.x - b.width/2));
        if (overlap <= 0 || overlap > reach(a)+reach(b)) continue;
        const left = Math.min(reach(a), Math.floor(a.x-a.width/2-edge));
        const right = Math.min(reach(b), Math.floor(w-edge-b.x-b.width/2));
        if (left < 0 || right < 0 || left+right < overlap || shifts.has(a.key)) continue;
        const move = clamp(Math.ceil(overlap/2), overlap-right, left);
        const line = Math.abs(a.y-b.y) <= 3 ? Math.min(a.y,b.y) : undefined;
        shifts.set(a.key, {dx:-move,dy:(line??a.y)-a.y});
        shifts.set(b.key, {dx:overlap-move,dy:(line??b.y)-b.y});
    }
    return shifts;
}

function place(item: NameAnchor, occupied: readonly Bounds[], w: number, h: number, nudge: Offset|undefined, prior?: Offset) {
    const {x,y,width,height,owner} = item;
    const maxLeft = w-edge-width, maxTop = h-edge-height;
    const home = Math.round(x-width/2), row = Math.round(y-height/2);
    const left = clamp(home+(nudge?.dx??0), edge, maxLeft);
    const make = (l: number, t: number) => ({left:l, top:t, right:l+width, bottom:t+height});
    const fits = (box: Bounds, space=gap) => box.top >= edge && box.bottom <= h-edge &&
        box.left >= edge && box.right <= w-edge &&
        !occupied.some(b=>collides(box,b,b===owner ? gap : space));
    const ideal = make(left,row+Math.round(nudge?.dy??0));
    // Wait for a little extra space before moving back. Subpixel camera movement
    // or one frame of a walk must not toggle a name between two lanes.
    const shifted = prior && (prior.dx !== left-home || prior.dy !== ideal.top-row);
    if (fits(ideal, shifted ? gap+3 : gap)) return ideal;
    // Follow the same side of a moving body until there is clearance above it.
    // These alternatives move with the feet, including when the camera pans.
    const fallback: Bounds[] = [];
    if (owner) {
        const beside = clamp(Math.round(owner.top+(owner.bottom-owner.top)*.2-height/2),edge,maxTop);
        const sides = [Math.floor(owner.left-gap-width),Math.ceil(owner.right+gap)];
        if (x<w/2) sides.reverse();
        fallback.push(make(clamp(home,edge,maxLeft),Math.ceil(owner.bottom+gap)),
            make(sides[0],beside),make(sides[1],beside));
        if (shifted) {
            const match = fallback.find(box=>Math.abs(box.top-row-prior.dy)<=2 &&
                Math.abs(box.left-home-prior.dx)<=2 && fits(box));
            if (match) return match;
        }
    }
    if (shifted && Math.abs(prior.dx)<=reach(item) && Math.abs(prior.dy)<=height+2*gap && (prior.dy || !nudge)) {
        const previous = make(home+prior.dx,row+prior.dy);
        if (fits(previous)) return previous;
    }
    if (shifted && fits(ideal)) return ideal;

    // Use the edges of actual obstacles. A fixed grid can miss a narrow opening
    // between a doorway, the player and a control at the bottom of the screen.
    const xs = new Set([left, clamp(home,edge,maxLeft)]);
    const ys = new Set([clamp(row,edge,maxTop)]);
    const range = height+2*gap;
    for (const b of occupied) {
        if (b.right < left-reach(item)-gap || b.left > left+width+reach(item)+gap ||
            b.bottom < row-range-gap || b.top > row+height+range+gap) continue;
        for (const l of [Math.floor(b.left-gap-width),Math.ceil(b.right+gap)]) {
            if (Math.abs(l-home)<=reach(item)) xs.add(l);
        }
        for (const t of [Math.floor(b.top-gap-height),Math.ceil(b.bottom+gap)]) {
            if (Math.abs(t-row)<=range) ys.add(t);
        }
    }
    let best: Bounds|undefined, cost = Infinity;
    for (const l of xs) for (const t of ys) {
        if (Math.abs(t-row)>range) continue;
        const score = Math.abs(l-left)+1.35*Math.abs(t-row);
        if (score>=cost) continue;
        const box = make(l,t);
        if (fits(box)) {best=box;cost=score;}
    }
    // Leave a crowded label out if even the three attached alternatives are blocked.
    return best ?? fallback.find(box=>fits(box));
}

/** Claims only ink, never enlarged touch padding. Keep track of positions relative
 * to the owner so scrolling, walking and zoom have no stale screen coordinates. */
export function arrangeNameplates(items: readonly NameAnchor[], obstacles: readonly Bounds[], w: number, h: number,
    previous = new Map<string,Offset>()) {
    const visible = items.filter(item=>inView(item,w,h));
    const shifts = balanceRow(visible,w);
    const occupied = obstacles.slice();
    const result = new Map<string,Bounds>();
    visible.sort((a,b)=>a.priority-b.priority || (a.key<b.key ? -1 : a.key>b.key ? 1 : 0));
    for (const item of visible) {
        const box = place(item,occupied,w,h,shifts.get(item.key),previous.get(item.key));
        if (!box) continue;
        // Two names need a wider word break than the clearance around a body.
        occupied.push({...box,left:box.left-gap,right:box.right+gap});
        result.set(item.key,box);
        previous.set(item.key,{dx:box.left-Math.round(item.x-item.width/2),dy:box.top-Math.round(item.y-item.height/2)});
    }
    for (const key of previous.keys()) if (!result.has(key)) previous.delete(key);
    return result;
}
