// Local review index for e2e-live/sector-seams.spec.ts. A walk alone cannot clear a seam.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const evidence = join(root, '.ci-evidence/seams');
mkdirSync(evidence, {recursive: true});
const read = f => JSON.parse(readFileSync(f, 'utf8'));
const coast = read(join(root, 'shared/coast-world.json'));
const home = read(join(root, 'shared/continuous-world-layout.json'));
const names = new Map(Object.entries({...read(join(root, 'shared/sector-floor-layout-data.json')).layouts,
    ...coast.layouts}).map(([id, s]) => [s.sector ?? Number(id), s.name]));
const reviewFile = join(evidence, 'review.json');
const review = existsSync(reviewFile) ? read(reviewFile) : {};
const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const routes = new Set();
const devices = ['desktop', 'phone'];
const rows = [];
const directions = new Map();
let complete = 0;
function walk(id, device, stage) {
    const path = [stage, id, device].join('/');
    const file = join(evidence, path, 'walk.json');
    if (!existsSync(file)) return;
    const data = read(file);
    if (data.id !== id || [data.from, data.to].sort((a,b) => a-b).join('-') !== id ||
        data.touch !== (device === 'phone') || data.frames.length < 4 ||
        ((stage === 'touch' || (['built','final'].includes(stage) && device === 'phone' && data.from < 101)) && !data.taps?.length) ||
        data.frames[0].sector !== data.from || data.frames.at(-1).sector !== data.to) throw Error('Invalid walk ' + path);
    directions.set(path, data.from + ' → ' + data.to);
    return data.frames.map(frame => {
        const url = path + '/' + frame.file;
        if (!existsSync(join(evidence, url))) throw Error('Missing frame ' + url);
        return url;
    });
}
for (const map of [home, coast.space]) for (const road of map.roads) {
    const pair = [road.a, road.b].map(e => typeof e === 'string' ? Number(e.split(':')[0]) : e.sector).sort((a,b) => a-b);
    const id = pair.join('-');
    if (routes.has(id)) throw Error('Duplicate route ' + id);
    routes.add(id);
    if (pair.some(n => !names.get(n))) throw Error('Missing sector name ' + id);
    const title = pair.map(n => n + ' ' + names.get(n)).join(' ↔ ');
    const checks = devices.map(device => {
        const entry = review[id]?.[device];
        const taps = map === home && device === 'phone' ? walk(id, device, 'touch') : undefined;
        const frames = entry?.stage ? walk(id, device, entry.stage)
            : walk(id, device, 'before') ?? walk(id, device, 'pilot') ?? taps;
        if (frames) complete++;
        const candidate = walk(id, device, 'after');
        if (entry && (!frames || !['Pass','Fail'].includes(entry.result))) throw Error('Unverified result ' + id);
        if (entry?.result === 'Fail' && (!entry.faults?.length || entry.faults.some(f => !frames[f.frame] || !f.description))) {
            throw Error('Failure needs screenshot and description ' + id);
        }
        const pair = id + '-' + device + '.png';
        const comparison = candidate && existsSync(join(evidence, pair)) ? pair : undefined;
        const direction = frames && directions.get(frames[0].split('/').slice(0,3).join('/'));
        const built = walk(id, device, 'final') ?? walk(id, device, 'built'), replay = walk(id, device, 'repeat');
        const spot = 'spot-' + pair;
        if ((entry?.repairResult && !built) || (entry?.replayResult && !replay)) throw Error('Missing recheck ' + id);
        if (entry?.repairResult && !['Pass', 'Fail'].includes(entry.repairResult)) throw Error('Unknown verdict ' + id);
        const findings = entry?.repairFaults ?? [];
        if (entry?.repairResult === 'Fail' && (!findings.length || findings.some(f => !built[f.frame] || !f.description))) {
            throw Error('Recheck failure needs a screenshot and description ' + id);
        }
        return {device, frames, taps, direction, candidate, comparison, built, replay, repeat:entry?.repeat,
            detail: built && existsSync(join(evidence,spot)) ? spot : undefined,
            current: built ? entry?.repairResult ?? 'Pending' : entry?.result ?? 'Pending', findings,
            repairResult:entry?.repairResult, replayResult:entry?.replayResult,
            result:entry?.result ?? (frames ? 'Review pending' : 'Walk pending'), faults: entry?.faults ?? []};
    });
    const result = checks.some(c => c.result === 'Fail') ? 'Fail' :
        checks.every(c => c.result === 'Pass') ? 'Pass' : 'Pending';
    const current = checks.some(c => c.current === 'Fail') ? 'Fail' :
        checks.every(c => c.current === 'Pass') ? 'Pass' : 'Pending';
    rows.push({id, title, region:map === home ? 'Home' : 'Coast', result, current, checks});
}
const gallery = (label, files) => !files ? '' : '<details><summary>' + label + ' · ' + files.length +
    ' frames</summary><div class="frames">' + files.map((url,i) => '<a href="' + url +
    '"><img loading="lazy" alt="Frame ' + i + '" src="' + url + '"></a>').join('') + '</div></details>';
const body = rows.map(row => '<tr id="road-' + row.id + '" class="row-' + row.current + ' baseline-' + row.result + '"><th>' + escape(row.title) +
    '<small>' + row.region + '</small><b class="' + row.current + '">' + row.current + '</b></th>' +
    row.checks.map(c => '<td><b class="' + c.current + '">' + c.current + '</b>' +
        (c.detail ? '<p><a href="' + c.detail + '">Compare at game size</a></p>' : '') +
        gallery('Rebuilt game',c.built) +
        c.findings.map(f => '<p><a href="' + c.built[f.frame] + '"><img loading="lazy" alt="Recheck at game size" src="' +
            c.built[f.frame] + '">' + escape(f.description) + '</a></p>').join('') +
        '<small>Baseline · ' + (c.direction || '') + ' · ' + c.result + '</small>' +
        c.faults.map(f => '<p><a href="' + c.frames[f.frame] + '"><img loading="lazy" alt="Open failure at game size" src="' +
            c.frames[f.frame] + '">' + escape(f.description) + '</a></p>').join('') +
        (c.comparison ? '<p><a href="' + c.comparison + '">Old and new at 1:1</a> · sample repainted</p>' : '') +
        gallery(c.taps && c.frames?.[0] !== c.taps[0] ? 'Initial walk' : 'Original walk', c.frames) +
        (c.taps && c.frames?.[0] !== c.taps[0] ? gallery('Touch only · ' + escape(c.repeat ?? 'repeat'), c.taps) : '') +
        gallery('Single browser recheck · ' + escape(c.replayResult ?? 'Pending'),c.replay) +
        gallery('Sample repair preview',c.candidate) + '</td>').join('') + '</tr>').join('');
const summary = complete + ' / ' + rows.length*2 + ' walks captured';
const counts = ['Pass','Fail','Pending'].map(label => rows.filter(r => r.result === label).length + ' ' + label).join(' · ');
const phoneCount = rows.filter(r => r.region === 'Home' ? r.checks[1].taps : r.checks[1].frames).length;
const findings = rows.filter(r => r.result === 'Fail');
const loading = findings.filter(r => r.checks.every(c => c.faults.every(f => f.kind === 'loading')));
const art = findings.filter(r => !loading.includes(r));
const alignment = art.filter(r => r.checks.some(c => c.faults.some(f => f.kind === 'alignment')));
const paint = art.filter(r => !alignment.includes(r));
const links = list => list.map(row => '<a href="#road-' + row.id + '">' + row.id + '</a>').join(' · ');
const samples = rows.filter(r => r.checks.every(c => c.comparison));
const remaining = rows.filter(r => r.current !== 'Pass');
const rechecked = rows.filter(r => r.checks.every(c => c.built && c.repairResult));
writeFileSync(join(evidence,'index.html'), `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Shinobi Journey · Border review</title>
<style>body{margin:4%;font:16px/1.5 system-ui;background:#171b1c;color:#e5e1da}main{max-width:1240px;margin:auto}
a,summary{color:#e5c78a;cursor:pointer}table{width:100%;table-layout:fixed;border-collapse:collapse}
th,td{text-align:left;vertical-align:top;padding:12px 6px;border-bottom:1px solid #465051}
thead{background:#171b1c;position:sticky;top:0}small{display:block;color:#aaa}b{color:#a8b9c2}.Fail{color:#ff997c}.Pass{color:#83d7ac}
.frames{max-height:65vh;overflow:auto}img{width:100%;height:auto}p{margin:.3em 0}summary{font-size:.9em}
td p img{display:block;max-height:230px;object-fit:contain;object-position:left;margin:6px 0}
tr:target{background:#273132}h2{font-size:1.15em;margin:1em 0 .2em}
#failures:checked ~ table .baseline-Pass.row-Pass{display:none}tr{scroll-margin-top:65px}
@media(max-width:600px){body{font-size:13px;margin:2%}td,th{overflow-wrap:anywhere}}</style>
<main><h1>Shinobi Journey · Border review</h1><p>${rows.length} connections · ${summary}</p>
<p><strong>Latest review · ${rows.length - remaining.length} Pass · ${remaining.filter(r => r.current === 'Fail').length} Fail · ${remaining.filter(r => r.current === 'Pending').length} Pending</strong></p>
<p>${rechecked.length} crossings rechecked on both screens in a production build. Other rows retain their baseline grade.</p>
${remaining.length ? '<h2>Open findings and pending checks</h2><p>' + links(remaining) + '</p>' : ''}
<p><strong>Baseline · ${counts}</strong> · ${phoneCount} touch-only crossings</p>
<p>Each row covers one road between neighbours. A failure on either screen counts against the road.
The review covers straight lines, changes in light or colour, and interrupted paths, rivers or cliffs in sampled gameplay frames.
Open a finding to see its screenshot at native size. Loading faults include the initial view and can be temporary.</p>
<p>Desktop 1366 × 768 · Touch emulation 390 × 844 · Sectors 54 and 99 have no walkable roads.</p>
<p>Every home route has a touch-only walk using successive taps on the road. Some early phone previews also used a keyboard
after the first tap. Where these showed a fault, both the initial walk and the touch repeat are included.
Coast phone runs use the touch trail control.</p>
<p>Walks use the local game with the day cycle off. Several browsers shared this machine during the first pass.
Loading times may differ on other devices. Each failure stays listed even if a later run was clear.</p>
<p>Grades cover the border art and loading during each crossing. A character can still cut across open ground on a
mainland approach, as at 2–3. The Frostveil arrival spot sits beside the road. The road layout and stand positions are unchanged.</p>
${existsSync(join(evidence, 'reference.json')) ? '<p>The game used the separate restyle snapshot for changed scenery and ground. Rebuilt walks load the repaired files directly from the production build.</p>' : ''}
<p>Comparisons show the original on the left and the updated walk on the right. Each pair uses the same art references.
Camera position, weather and passing characters can vary between walks.
The baseline verdict stays visible for comparison.</p>
<h2>Sample repairs</h2><p>${links(samples)}</p>
<h2>Original findings</h2>
<h2>Paint · ${paint.length}</h2><p>${links(paint)}</p>
<h2>Route alignment · ${alignment.length}</h2><p>${links(alignment)}</p>
<h2>Loading only · ${loading.length}</h2><p>${links(loading)}</p>
<input type="checkbox" id="failures"><label for="failures"> Show only original or open findings</label>
<table><thead><tr><th>Crossing</th><th>Desktop</th><th>Phone</th></tr></thead><tbody>${body}</tbody></table></main></html>`);
writeFileSync(join(evidence,'routes.json'), JSON.stringify(rows,null,2)+'\n');
console.log(summary, counts, phoneCount + ' touch only', rechecked.length + ' rechecked', remaining.length + ' open');
