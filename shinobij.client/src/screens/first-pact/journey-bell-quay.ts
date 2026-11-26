import { naturalPattern, terrainCanvas } from './journey-materials';

const unit = 32;

// Dress the bellhouse, stair nosings and canal coping from the same quarry stone.
function flagstones(c: CanvasRenderingContext2D, stone: CanvasPattern) {
    const sheet = terrainCanvas(192, 112), p = sheet.getContext('2d')!;
    p.fillStyle = stone;
    p.fillRect(0, 0, sheet.width, sheet.height);
    p.fillStyle = '#79766989';
    p.fillRect(0, 0, sheet.width, sheet.height);
    const courses = [[-16, 30, 90, 141, 176], [-45, 14, 62, 115, 147],
        [-19, 36, 87, 132, 173], [-42, 8, 60, 107, 150]];
    courses.forEach((seams, course) => {
        const y = course * 28;
        for (let i = 0; i < seams.length; i++) {
            const x = seams[i], next = seams[i + 1] ?? seams[1] + sheet.width;
            p.fillStyle = ['#d4c6a418', '#494a490e', '#ebdfc111', '#4c48421c'][(i + course) % 4];
            p.fillRect(x, y + 1, next - x, 27);
            p.fillStyle = '#393a365e';
            p.fillRect(x, y, next - x, 1.4);
            p.fillRect(x, y, 1.2, 28);
            p.fillStyle = '#dbd4b44a';
            p.fillRect(x + 1.4, y + 1.4, next - x - 2.8, 1);
            p.fillRect(x + 1.2, y + 2.4, .8, 23);
        }
    });
    return c.createPattern(sheet, 'repeat')!;
}

export function drawBellQuay(c: CanvasRenderingContext2D, rows: string[], atlas: HTMLImageElement) {
    const stone = naturalPattern(c, atlas, 2, 2, 105), paving = flagstones(c, stone);
    const paint = (x:number, y:number, w:number, h:number, ink:string | CanvasPattern) => {
        c.fillStyle = ink;
        c.fillRect(x, y, w, h);
    };
    function ledge(x:number, y:number, width:number, height:number) {
        paint(x, y, width, height, stone);
        paint(x, y, width, height, '#4d4942a6');
        for (let joint = x + 24; joint < x + width; joint += 44) {
            paint(joint, y + 7, 1.5, height - 7, '#272a276e');
        }
        paint(x, y, width, 7, paving);
        paint(x, y + 6, width, 1.5, '#c7bc9d');
        paint(x, y + 8, width, 2, '#302d2860');
        paint(x, y + height - 2, width, 2, '#383b3490');
    }
    for (const [y, row] of rows.entries()) {
        for (let x = 0; x < row.length; x++) {
            if ('sSd:'.includes(row[x])) paint(x * unit, y * unit, unit, unit, paving);
        }
        // The full width of a flight comes from its walkable tread cells.
        const start = row.indexOf(':');
        if (start < 0) continue;
        const end = row.lastIndexOf(':') + 1, left = start * unit, right = end * unit, top = y * unit;
        const wallStart = row.indexOf('|') * unit, wallEnd = (row.lastIndexOf('|') + 1) * unit;
        for (const [x, width] of [[wallStart, left - wallStart], [right, wallEnd - right]]) {
            paint(x, top, width, unit, paving);
            ledge(x, top + 7, width, 24);
            const shade = c.createLinearGradient(0, top + 31, 0, top + 39);
            shade.addColorStop(0, '#29282065'); shade.addColorStop(1, 'transparent');
            c.fillStyle = shade; c.fillRect(x, top + 31, width, 8);
        }
        for (let tread = 0; tread < 4; tread++) {
            const u = left - tread * .8, v = top + tread * 8, width = right - left + tread * 1.6;
            paint(u, v, width, 8, paving);
            paint(u, v, width, 5, '#d5d0b044');
            paint(u, v + 4, width, 1.4, '#d5c9aa');
            paint(u, v + 5.4, width, 2.6, '#423e37ac');
            paint(u + width * (tread % 2 ? .36 : .67), v, 1, 4, '#45453f6b');
        }
        // Stepped cheek walls finish the cut ends of each tread. Their feet
        // flare onto the lower landing and remain outside the walking line.
        for (const side of [-1, 1]) {
            for (let step = 0; step < 4; step++) {
                const x = side < 0 ? left - 8 - step : right + step;
                ledge(x, top - 3 + step * 8, 8, 11);
            }
        }
    }
    const waterLeft = rows[0].indexOf('~') * unit, waterRight = (rows[0].lastIndexOf('~') + 1) * unit;
    const height = rows.length * unit;
    const shade = c.createLinearGradient(waterLeft, 0, waterRight, 0);
    shade.addColorStop(0,'#172e31b5'); shade.addColorStop(.17,'#21424424');
    shade.addColorStop(.85,'transparent'); shade.addColorStop(1,'#1a323659');
    c.fillStyle = shade; c.fillRect(waterLeft, 0, waterRight - waterLeft, height);
    for (const edge of [waterLeft, waterRight]) {
        const x = edge === waterLeft ? edge - 6 : edge - 2;
        paint(x, 0, 8, height, stone);
        paint(x, 0, 8, height, '#91877196');
        paint(x + 1, 0, 1.4, height, '#c9bfa5');
        paint(x + 6, 0, 2, height, '#343b34b0');
        for (let y = 14; y < height; y += 37) paint(x, y, 8, 1.4, '#4b4a40aa');
        const wet = edge === waterLeft ? x + 8 : x - 4;
        paint(wet, 0, 4, height, '#424d46af');
        for (let y = 31; y < height; y += 37) paint(wet, y, 4, 1.5, '#253c3a96');
    }
}
