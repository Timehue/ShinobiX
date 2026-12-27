// Print a First Pact area as text: where feet can go, and what stands where.
//   node --import tsx scripts/first-pact-area.mts <areaId> [x0 y0 x1 y1]
//   node --import tsx scripts/first-pact-area.mts --list
// '.' is walkable, '#' is not. Letters mark sites and are listed underneath.
// Pass a window to read a large road a piece at a time.
import { journeyArea, journeyAreas, journeyWalkMask } from '../shared/first-pact-journey-world.ts';
import { roadMeadows } from '../shared/first-pact-meadows.ts';

const [id, ...window] = process.argv.slice(2);
if (!id || id === '--list') {
    for (const area of journeyAreas()) console.log(area.id.padEnd(26), area.kind.padEnd(8), 'district', area.district, area.width + 'x' + area.height, area.frontier ? 'frontier' : '');
    process.exit(0);
}
const area = journeyArea(id);
if (!area) { console.error('No area called ' + id); process.exit(1); }
const mask = journeyWalkMask(area, true);
const [x0 = 0, y0 = 0, x1 = area.width - 1, y1 = area.height - 1] = window.map(Number);
const marks = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const shown = area.sites.filter(site => site.tile[0] >= x0 && site.tile[0] <= x1 && site.tile[1] >= y0 && site.tile[1] <= y1);
const grid: string[][] = [];
for (let y = y0; y <= y1; y++) {
    grid.push([]);
    for (let x = x0; x <= x1; x++) grid[y - y0].push(mask[y * area.width + x] ? '.' : '#');
}
for (const [mx, my] of roadMeadows(area.id)) if (mx >= x0 && mx <= x1 && my >= y0 && my <= y1) grid[my - y0][mx - x0] = '*';
shown.forEach((site, i) => { grid[site.tile[1] - y0][site.tile[0] - x0] = marks[i % marks.length]; });
console.log(area.id + ' "' + area.name + '" ' + area.kind + ' district ' + area.district + ' ' + area.width + 'x' + area.height + ' showing x ' + x0 + '-' + x1 + ', y ' + y0 + '-' + y1);
console.log('     ' + Array.from({ length: x1 - x0 + 1 }, (_, i) => (x0 + i) % 10 === 0 ? String(Math.floor((x0 + i) / 10) % 10) : ' ').join(''));
console.log('     ' + Array.from({ length: x1 - x0 + 1 }, (_, i) => (x0 + i) % 10).join(''));
grid.forEach((row, i) => console.log(String(y0 + i).padStart(4) + ' ' + row.join('')));
shown.forEach((site, i) => console.log(marks[i % marks.length], site.kind.padEnd(7), site.id.padEnd(22), JSON.stringify(site.tile), site.paint ? 'stands ' + JSON.stringify(site.paint) : '', '"' + site.name + '"', site.target ? '-> ' + site.target.area : '', site.forced ? 'forced' : '', site.watch ? 'watch' : ''));
if (roadMeadows(area.id).length) console.log('* wild meadows', JSON.stringify(roadMeadows(area.id)));
