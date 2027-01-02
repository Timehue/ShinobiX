import type { JourneySite } from '../../../../shared/first-pact-journey-world';
import { journeyFigure } from './journey-figures';
import { arrangeNameplates, edge, gap, inside, type Bounds, type Offset } from './journey-label-layout';

type Subject =
    | { role: 'resident' | 'place' | 'object' | 'challenger' }
    | { role: 'traveler'; busy: boolean }
    | { role: 'wildlife'; wild?: number; level?: number };

export type JourneyCaption = Subject & {
    text: string; x: number; y: number; distance: number; site?: JourneySite;
};

export function siteSubject(site: JourneySite, cleared: readonly string[]): Subject {
    if (site.kind === 'battle' && site.encounter && !cleared.includes(site.encounter)) return { role: 'challenger' };
    if (journeyFigure(site)) return { role: 'resident' };
    if (site.kind === 'animal') return { role: 'wildlife' };
    if (site.kind === 'door' || site.kind === 'tower') return { role: 'place' };
    return { role: 'object' };
}

/** Keep instructions on Interact. Preserve route-specific wording such as a ferry or a back door. */
export function doorTitle(action: string, destination: string) {
    return action === 'Enter ' + destination || action === 'Return to ' + destination ||
        action === 'Open ' + destination + ' door' || action === 'Continue to ' + destination
        ? destination : action;
}

/** Read the field palette once when the canvas mounts, outside the animation loop. */
export function fieldType(canvas: HTMLCanvasElement) {
    const style = getComputedStyle(canvas);
    const token = (key: string) => style.getPropertyValue('--' + key).trim();
    const display = token('font-display') || 'Georgia, serif';
    const body = token('font-body') || 'system-ui, sans-serif';
    return {
        resident: '400 10.5px ' + display, challenger: '600 10.5px ' + display,
        place: '600 10px ' + display, object: '600 10.5px ' + body,
        traveler: '700 10.5px ' + body, wildlife: 'italic 700 10.5px ' + body,
        detail: '600 9.5px ' + body,
        ink: token('field-ink'), name: token('field-name'), paper: token('field-paper'),
        friend: token('field-traveler'),
        leaf: token('field-wildlife'), alert: token('field-alert'),
    };
}
type FieldType = ReturnType<typeof fieldType>;

export function measureNameplate(c: CanvasRenderingContext2D, type: FieldType, caption: JourneyCaption, viewport: number) {
    const detail = caption.role === 'traveler' ? caption.busy ? 'Busy' : ''
        : caption.role === 'wildlife' && caption.level ? 'Lv ' + caption.level : '';
    const font = type[caption.role];
    const padding = caption.role === 'place' ? 3 : 2;
    c.font = font;
    const titleWidth = c.measureText(caption.text).width;
    if (detail) c.font = type.detail;
    const detailSpan = detail ? Math.ceil(c.measureText(detail).width) + 4 : 0;
    const width = Math.min(viewport - edge*2, 2 * Math.ceil((titleWidth + detailSpan) / 2 + padding));
    return { width, height: 12, detail, detailSpan, font, padding };
}

type Plate = ReturnType<typeof measureNameplate>;

export type FigureBounds = Bounds & {
    wild?:number; peer?:string; site?:JourneySite; self?:boolean; companion?:boolean;
    /** The visible silhouette can be shorter than the clickable sprite cell. */
    ink?:Bounds; touch?:Bounds;
};

const silhouette = (body: FigureBounds) => body.ink ?? body;

/** Place all labels before painting. Doors, speech and moving actors share the same space. */
export function paintNameplates(c: CanvasRenderingContext2D, type: FieldType, captions: readonly JourneyCaption[],
    figures: FigureBounds[], controls: readonly Bounds[], w: number, h: number, previous: Map<string,Offset>,
    focus?: JourneySite) {
    const occupied = [...controls,...figures.map(silhouette)];
    const entries = captions.map(caption=>{
        const {site,role,text} = caption;
        const peer = role==='traveler' ? text : undefined;
        const wild = role==='wildlife' ? caption.wild : undefined;
        const key = site ? 'site/'+site.id : peer ? 'peer/'+peer : 'pet/'+wild;
        const figure = figures.find(f=>site ? f.site===site : peer ? f.peer===peer : wild!==undefined && f.wild===wild);
        const owner = figure && silhouette(figure);
        const plate = measureNameplate(c,type,caption,w);
        let {x,y} = caption;
        if (owner) {
            // Use the measured doorway or prop, even when it is offset from the approach tile.
            x = (owner.left+owner.right)/2;
            const above = Math.floor(owner.top)-gap-plate.height/2;
            y = role==='place' ? Math.min(above,caption.y) : above;
        }
        const priority = site && site===focus ? 0 : wild!==undefined || caption.distance<=1 ? 1
            : role==='challenger' || role==='place' ? 2 : caption.distance<=3 ? 3 : 4;
        return {key,x,y,owner,priority,width:plate.width,height:plate.height,caption,plate,site,peer,wild};
    });
    const placements = arrangeNameplates(entries,occupied,w,h,previous);
    for (const entry of entries) {
        const bounds = placements.get(entry.key);
        if (!bounds) continue;
        drawNameplate(c,type,entry.caption,entry.plate,bounds);
        figures.push({...bounds,site:entry.site,peer:entry.peer,wild:entry.wild,touch:nameplateTarget(bounds)});
    }
}

/** Ink and sprites win over invisible padding. In a shared margin, prefer the closest text. */
export function figureAt(figures: readonly FigureBounds[], x: number, y: number) {
    let nearest: FigureBounds|undefined, best = Infinity;
    for (let i=figures.length-1; i>=0; i--) {
        const f = figures[i];
        // The traveler and the trailing companion never cover what stands behind them.
        if (f.self || f.companion) continue;
        if (inside(f,x,y)) return f;
        if (!f.touch || !inside(f.touch,x,y)) continue;
        const distance = Math.max(f.left-x,x-f.right,0)**2 + Math.max(f.top-y,y-f.bottom,0)**2;
        if (distance<best) {nearest=f;best=distance;}
    }
    return nearest;
}

/** Leave the visible plate slim while preserving a forgiving touch target. */
export function nameplateTarget(box: Bounds): Bounds {
    const dx = Math.max(7, (50 - box.right + box.left) / 2);
    const dy = Math.max(0, (26 - box.bottom + box.top) / 2);
    return { left: box.left - dx, right: box.right + dx, top: box.top - dy, bottom: box.bottom + dy };
}

export function drawNameplate(c: CanvasRenderingContext2D, type: FieldType, caption: JourneyCaption,
    plate: Plate, bounds: Bounds) {
    const { left, right, top, bottom } = bounds;
    const { width, height, detail, detailSpan, font, padding } = plate;
    const x = (left + right) / 2, y = (top + bottom) / 2;
    const { role } = caption;
    const inner = width - 2 * padding;
    const nameWidth = Math.max(1, inner - detailSpan);
    const titleX = x - detailSpan / 2;
    c.save();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = font;
    if (role === 'place') {
        // A fine paper sign is reserved for destinations.
        c.fillStyle = '#371e14cc'; c.fillRect(left, top, width, height);
        c.fillStyle = type.paper; c.fillRect(left + 1, top + 1, width - 2, height - 2);
        c.fillStyle = type.ink;
    } else {
        // Trace just the letters so no banner covers the scene behind a figure.
        c.lineJoin = 'round'; c.lineWidth = 2.5;
        c.strokeStyle = role === 'challenger' ? '#40150f' : '#150f0c';
        c.strokeText(caption.text, titleX, y, nameWidth);
        c.fillStyle = role === 'challenger' ? type.alert
            : role === 'resident' ? type.name : role === 'traveler' ? type.friend
            : role === 'wildlife' ? type.leaf : '#fffaf0';
    }
    c.fillText(caption.text, titleX, y, nameWidth);
    if (detail) {
        const detailX = right - padding - (detailSpan - 4) / 2;
        c.font = type.detail;
        c.strokeText(detail, detailX, y, detailSpan - 4);
        c.fillStyle = '#e5f7f6';
        c.fillText(detail, detailX, y, detailSpan - 4);
    }
    c.restore();
}
