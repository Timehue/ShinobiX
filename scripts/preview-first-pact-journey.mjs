import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Build a portable editorial read-through from the same events the VN adapter consumes.
const root = fileURLToPath(new URL('../', import.meta.url));
const [sceneBook, handoffBook] = await Promise.all([
    readFile(path.join(root, 'shared/first-pact-scenes.json'), 'utf8'),
    readFile(path.join(root, 'docs/first-pact-journey-scenes.json'), 'utf8'),
]);
const events = JSON.parse(sceneBook);
if (JSON.stringify(events) !== JSON.stringify(JSON.parse(handoffBook))) {
    throw new Error('The handoff scene book differs from the playable journey. Reconcile the two editions before review.');
}
const publicDir = path.join(root, 'shinobij.client/public');
const images = {};
const artwork = new Set(events.flatMap(event => [
    event.image,
    ...event.vnPages.flatMap(page => [page.rightImage, page.image]).filter(Boolean),
]));
for (const image of artwork) {
    if (!/^\/(?:scenes|portraits)\/[\w/-]+\.webp$/.test(image)) throw new Error('Unexpected scene image: ' + image);
    const bytes = await readFile(path.join(publicDir, image));
    images[image] = 'data:image/webp;base64,' + bytes.toString('base64');
}

const document = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>The Six Shrines · Story reader</title>
<style>
* {box-sizing:border-box}
body {margin:0;background:#0a1020;color:#f7f2e6;font:16px/1.5 system-ui,sans-serif}
main {max-width:960px;margin:auto;padding:clamp(12px,3vw,36px)}
header,nav,.controls {display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
h1,h2,blockquote {font-family:Georgia,serif;font-weight:normal}
h1 {font-size:clamp(1.5rem,4vw,2.3rem);margin:0}
h2 {font-size:1.1rem;color:#f0d7a6;margin:0}
label,small {color:#d2c7ae} select,button {font:inherit;color:inherit;border:1px solid #8b714d;background:#172035;border-radius:5px;padding:8px 12px;min-height:44px;max-width:100%}
button {cursor:pointer} button:disabled {opacity:.5;cursor:default} :focus-visible {outline:3px solid #efc16d;outline-offset:3px}
.stage {position:relative;isolation:isolate;overflow:hidden;margin-top:18px;height:clamp(190px,42vh,430px);background:#111a2c;border-radius:7px 7px 0 0}
.stage img {display:block;position:absolute}.back {height:100%;width:100%;object-fit:cover}.stage .face {right:4%;bottom:0;max-width:44%;height:86%;object-fit:contain;object-position:bottom}.stage [hidden] {display:none}
.panel {background:#151e31;border-top:1px solid #8b714d;padding:clamp(14px,3vw,28px);border-radius:0 0 7px 7px}
blockquote {margin:.4em 0 .8em;font-size:clamp(1.25rem,3vw,1.75rem);line-height:1.4;min-height:2.8em}
nav {margin-top:16px} select {width:min(19rem,90vw)} @media(max-width:520px){header{align-items:flex-start;flex-direction:column}}
</style>
<main>
<header><h1>The Six Shrines</h1><label>Scene <select id="scenes"></select></label></header>
<div class="stage"><img id="back" class="back" alt=""><img id="face" class="face" alt=""></div>
<section class="panel" aria-live="polite"><small id="place"></small><h2 id="speaker"></h2><blockquote id="line"></blockquote></section>
<nav aria-label="Story pages"><small id="progress"></small><div class="controls"><button id="prev">Previous</button><button id="next">Next</button></div></nav>
</main>
<script type="application/json" id="pack">${JSON.stringify({ events, images }).replaceAll('<', '\\u003c')}</script>
<script>
const {events,images}=JSON.parse(document.getElementById('pack').textContent);
const get=id=>document.getElementById(id);
const pages=events.flatMap((event,index)=>event.vnPages.map((page,i)=>({event,index,page,i})));
events.forEach((event,i)=>get('scenes').add(new Option(event.name,String(i))));
let current=0;
function show(index) {
    current=Math.max(0,Math.min(index,pages.length-1));
    const {event,page,i,index:scene}=pages[current];
    get('scenes').value=String(scene);
    get('back').src=images[page.image || event.image];
    get('back').style.objectPosition=page.cinematic?.backgroundPosition || '50% 50%';
    const face=get('face');
    face.hidden=page.offscreenVoices || !page.rightImage;
    if(page.rightImage) face.src=images[page.rightImage];
    else face.removeAttribute('src');
    get('place').textContent=page.scene || event.vnScene;
    get('speaker').textContent=page.speaker;
    get('line').textContent=page.dialogue.join(' ');
    get('progress').textContent=event.name+' · '+(i+1)+' of '+event.vnPages.length;
    get('prev').disabled=current===0;
    get('next').disabled=current===pages.length-1;
    history.replaceState(null,'','#'+page.id);
}
get('scenes').onchange=event=>show(pages.findIndex(p=>p.index===Number(event.target.value)));
get('prev').onclick=()=>show(current-1);
get('next').onclick=()=>show(current+1);
document.addEventListener('keydown',event=>{
    if(event.target.tagName==='SELECT'||event.altKey||event.ctrlKey||event.metaKey) return;
    if(event.key==='ArrowLeft'||event.key==='ArrowRight') {
        event.preventDefault();
        show(current+(event.key==='ArrowLeft'?-1:1));
    }
});
show(Math.max(0,pages.findIndex(p=>p.page.id===location.hash.slice(1))));
</script>
</html>`;

const out = path.join(root, '.ci-evidence/first-pact-journey/story-reader.html');
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, document);
console.log(out);
