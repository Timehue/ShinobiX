import type { JourneySite } from '../../../../shared/first-pact-journey-world';
import { journeyFigure } from './journey-figures';

type Subject =
    | { role: 'resident' | 'place' | 'object' | 'challenger' }
    | { role: 'traveler'; busy: boolean }
    | { role: 'wildlife'; wild?: number; rare?: boolean; alert?: boolean };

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
        resident: '400 12px ' + display, challenger: '400 12px ' + display,
        place: '600 11px ' + display, object: '600 11.5px ' + body,
        traveler: '700 12px ' + body, wildlife: 'italic 700 12px ' + body,
        detail: '600 10px ' + body,
        ink: token('field-ink'), name: token('field-name'), paper: token('field-paper'),
        gold: token('field-gold'), friend: token('field-traveler'),
        leaf: token('field-wildlife'), alert: token('field-alert'),
    };
}
type FieldType = ReturnType<typeof fieldType>;

function subtitle(subject: Subject) {
    switch (subject.role) {
        case 'traveler': return subject.busy ? 'Busy' : '';
        case 'wildlife': return [subject.rare && 'Rare', subject.alert && 'On guard'].filter(Boolean).join(' · ');
        default: return '';
    }
}

export function measureNameplate(c: CanvasRenderingContext2D, type: FieldType, caption: JourneyCaption, viewport: number) {
    const detail = subtitle(caption);
    const font = type[caption.role];
    const padding = caption.role === 'object' ? 3 : caption.role === 'challenger' ? 7 : 5;
    c.font = font;
    const titleWidth = c.measureText(caption.text).width;
    if (detail) c.font = type.detail;
    const detailSpan = detail ? Math.ceil(c.measureText(detail).width) + 7 : 0;
    const width = Math.min(viewport - 4, 2 * Math.ceil((titleWidth + detailSpan) / 2 + padding));
    return { width, height: 16, detail, detailSpan, font, padding };
}

type Bounds = { left: number; right: number; top: number; bottom: number };
type Plate = ReturnType<typeof measureNameplate>;

/** Place only the visible ink here so larger touch targets do not push adjacent names away. */
export function placeNameplate(caption: JourneyCaption, plate: Pick<Plate, 'width' | 'height'>,
    occupied: readonly Bounds[], w: number, h: number, tile: number, figureHeight: number): Bounds | undefined {
    const { width, height } = plate, half = height / 2;
    if (width <= 0 || caption.x < -width / 2 || caption.x > w + width / 2 ||
        caption.y < -figureHeight || caption.y > h + figureHeight) return;
    const preferred = caption.y;
    for (const offset of caption.distance <= 1 ? [0, -tile, tile] : [0]) {
        const left = Math.max(2, Math.min(w - width - 2, Math.round(caption.x + offset - width / 2)));
        const right = left + width;
        const overlaps = occupied.filter(r => right + 2 > r.left && left - 2 < r.right);
        const rows = [Math.max(half, Math.min(h - half, Math.round(preferred))),
            ...overlaps.flatMap(r => [Math.floor(r.top) - half - 2, Math.ceil(r.bottom) + half + 2])];
        rows.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred));
        const y = rows.find(y => y >= half && y <= h - half && Math.abs(y - preferred) <= figureHeight + 24 &&
            overlaps.every(r => y + half + 1 < r.top || y - half - 1 > r.bottom));
        if (y !== undefined) return { left, right, top: y - half, bottom: y + half };
    }
}

/** Leave the visible plate slim while preserving a forgiving touch target. */
export function nameplateTarget(box: Bounds): Bounds {
    const dx = Math.max(3, (36 - box.right + box.left) / 2);
    const dy = Math.max(0, (26 - box.bottom + box.top) / 2);
    return { left: box.left - dx, right: box.right + dx, top: box.top - dy, bottom: box.bottom + dy };
}

export function drawNameplate(c: CanvasRenderingContext2D, type: FieldType, caption: JourneyCaption,
    plate: Plate, bounds: Bounds) {
    const { left, right, top, bottom } = bounds;
    const { width, height, detail, detailSpan, font, padding } = plate;
    const x = (left + right) / 2, y = (top + bottom) / 2;
    const { role } = caption;
    const alerted = role === 'wildlife' && caption.alert;
    const inner = width - 2 * padding;
    const nameWidth = Math.max(1, inner - detailSpan);
    const titleX = x - detailSpan / 2;
    c.save();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = font;
    if (role === 'place') {
        // A narrow paper slip with lacquered ends.
        c.fillStyle = '#321f16dc'; c.fillRect(left, top + 1, width, height - 1);
        c.fillStyle = type.paper; c.fillRect(left + 2, top + 2, width - 4, height - 4);
        c.fillStyle = '#803f25';
        for (const end of [left, right - 2]) c.fillRect(end, top, 2, height);
        c.fillStyle = type.ink;
    } else if (role === 'challenger') {
        // Short, tapered ends. The pose alone conveys facing.
        c.fillStyle = '#511d18f5';
        c.beginPath();
        c.moveTo(left, y); c.lineTo(left + 4, top + 1); c.lineTo(right - 4, top + 1);
        c.lineTo(right, y); c.lineTo(right - 4, bottom - 1); c.lineTo(left + 4, bottom - 1);
        c.closePath(); c.fill();
        c.fillStyle = type.gold;
        c.fillRect(left + 4, top + 1, width - 8, 1);
        c.fillRect(left + 4, bottom - 2, width - 8, 1);
        c.fillStyle = type.name;
    } else {
        // Fade to the painting instead of putting a solid panel behind every name.
        if (role !== 'object') {
            const wash = c.createLinearGradient(left, 0, right, 0);
            const tint = role === 'resident' ? '#201714c7' : role === 'traveler' ? '#102633ec'
                : alerted ? '#311912eb' : '#13241de8';
            const edge = Math.min(.3, 6 / width);
            wash.addColorStop(0, 'transparent'); wash.addColorStop(edge, tint);
            wash.addColorStop(1 - edge, tint); wash.addColorStop(1, 'transparent');
            c.fillStyle = wash; c.fillRect(left, top + 1, width, height - 2);
            if (role === 'resident') {
                c.fillStyle = type.gold; c.fillRect(left + 5, bottom - 1, width - 10, 1);
            }
        }
        c.lineJoin = 'round'; c.lineWidth = role === 'object' ? 2.6 : 1.6; c.strokeStyle = '#171310';
        c.strokeText(caption.text, titleX, y, nameWidth);
        c.fillStyle = role === 'resident' ? type.name : role === 'traveler' ? type.friend
            : role === 'wildlife' ? (alerted ? type.alert : type.leaf) : '#fffaf0';
    }
    c.fillText(caption.text, titleX, y, nameWidth);
    if (detail) {
        const start = right - padding - detailSpan;
        c.font = type.detail;
        c.fillStyle = '#ebdfbd96'; c.fillRect(Math.round(start) + 3, y - 3, 1, 6);
        c.fillStyle = role === 'wildlife' ? (alerted ? type.alert : type.gold) : '#e5f7f6';
        c.fillText(detail, start + (detailSpan + 7) / 2, y, Math.max(1, detailSpan - 7));
    }
    c.restore();
}
