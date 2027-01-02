type Rect={x:number;y:number;width:number;height:number};
type Shift={x:number;y:number};
const gap=4;
const intersects=(a:Rect,b:Rect)=>a.x<b.x+b.width+gap&&a.x+a.width+gap>b.x&&a.y<b.y+b.height+gap&&a.y+a.height+gap>b.y;

/** Keep a valid placement through motion; prefer a small horizontal nudge to
 * moving a name several rows away from its owner. Never change the hit target. */
export function placeWandererLabel(rect:Rect,bounds:Rect,occupied:readonly Rect[],previous:Shift,owner?:Rect):Shift {
    const clamp=(x:number,y:number)=>({x:Math.max(bounds.x,Math.min(bounds.x+bounds.width-rect.width,rect.x+x))-rect.x,
        y:Math.max(bounds.y,Math.min(bounds.y+bounds.height-rect.height,rect.y+y))-rect.y});
    const ownerGap=(shift:Shift)=>owner?Math.hypot(Math.max(owner.x-rect.x-shift.x-rect.width,rect.x+shift.x-owner.x-owner.width,0),Math.max(owner.y-rect.y-shift.y-rect.height,rect.y+shift.y-owner.y-owner.height,0)):0;
    const clear=(shift:Shift)=>{const box={...rect,x:rect.x+shift.x,y:rect.y+shift.y};return !occupied.some(other=>intersects(box,other))&&(!owner||ownerGap(shift)<=Math.max(28,owner.height*1.2));};
    // Most names already fit. A close resolved name can also stay put while
    // the original lane is occupied; avoid rebuilding a search every frame.
    const preferred=clamp(0,0);if(clear(preferred))return preferred;
    // After two workers pass each other, a formerly valid lane can be over
    // the other worker's head. Only keep a sticky offset near the speaker.
    const prior=clamp(previous.x,previous.y);
    if(owner&&(previous.x||previous.y)&&Math.abs(prior.x)<=rect.width/3&&clear(prior))return prior;
    // Search only rows where an obstacle starts or ends. On each row, merge the
    // blocked horizontal spans in one pass. This bounds work in a crowded market.
    const reach=owner ? Math.max(28,owner.height*1.2) : Infinity;
    const xMin=Math.max(bounds.x,owner ? owner.x-reach-rect.width : -Infinity);
    const xMax=Math.min(bounds.x+bounds.width-rect.width,owner ? owner.x+owner.width+reach : Infinity);
    const yMin=Math.max(bounds.y,owner ? owner.y-reach-rect.height : -Infinity);
    const yMax=Math.min(bounds.y+bounds.height-rect.height,owner ? owner.y+owner.height+reach : Infinity);
    if(xMin>xMax||yMin>yMax)return preferred;
    const nearby=occupied.filter(b=>b.x+b.width+gap>xMin&&b.x-gap<xMax+rect.width&&
        b.y+b.height+gap>yMin&&b.y-gap<yMax+rect.height).sort((a,b)=>a.x-b.x);
    const rows=new Set([Math.max(yMin,Math.min(yMax,rect.y)),yMin,yMax]);
    for(const b of nearby){
        const above=b.y-gap-rect.height,below=b.y+b.height+gap;
        if(above>=yMin&&above<=yMax)rows.add(above);
        if(below>=yMin&&below<=yMax)rows.add(below);
    }
    let choice=preferred,best=Infinity;
    for(const y of [...rows].sort((a,b)=>Math.abs(a-rect.y)-Math.abs(b-rect.y))){
        const vertical=Math.abs(y-rect.y)*1.2;
        if(vertical>best)break;
        let left=xMin,right=xMax;
        if(owner){
            const dy=Math.max(owner.y-y-rect.height,y-owner.y-owner.height,0);
            const dx=Math.sqrt(Math.max(0,reach*reach-dy*dy));
            left=Math.max(left,owner.x-rect.width-dx);
            right=Math.min(right,owner.x+owner.width+dx);
        }
        const consider=(end:number)=>{
            if(end<left)return;
            const x=Math.max(left,Math.min(rect.x,end));
            const cost=Math.abs(x-rect.x)+vertical;
            if(cost<best){best=cost;choice={x:x-rect.x,y:y-rect.y};}
        };
        for(const b of nearby){
            if(b.x-gap>=right+rect.width||left>right)break;
            if(y>=b.y+b.height+gap||y+rect.height<=b.y-gap)continue;
            consider(b.x-gap-rect.width);
            left=Math.max(left,b.x+b.width+gap);
        }
        consider(right);
    }
    return choice;
}

/** Fixed world controls and signs reserve the same space for roofs and people. */
export const worldOverlaySelector = [
    '.world-run-toggle','.story-field-journal',
    '.continuous-world-status','.sector-boss-beacon','.sector-world-boss-name',
    '.coast-chief-name','.coast-door-label',
].join(',');

function actorRect(parent:HTMLElement) {
    const sprite=parent.querySelector('.sector-avatar-body')??parent;
    const box=sprite.getBoundingClientRect();
    // Fitted models have their own ground-to-crown height. The hidden portrait
    // still supplies the footprint but can be shorter than the visible model.
    const height=parseFloat(parent.style.getPropertyValue('--sector-model-height'));
    return height>box.height ? new DOMRect(box.x,box.bottom-height,box.width,height) : box;
}

const pending=new WeakSet<Element>(),next=new WeakMap<Element,number>(),shifts=new WeakMap<HTMLElement,Shift>();
/** Batch moving actors across the board and the player layer. Even the last
 * movement of a short step must get a pass when the previous frame was busy. */
export function layoutWandererLabels(figure:HTMLElement) {
    const scene=figure.closest('.continuous-world-map')??figure.closest('.pixel-map');
    if(!scene||document.hidden||pending.has(scene))return;
    pending.add(scene);
    requestAnimationFrame(function layout(now){
        if(!scene.isConnected||document.hidden){pending.delete(scene);return;}
        if(now<(next.get(scene)??0)){requestAnimationFrame(layout);return;}
        pending.delete(scene);
        next.set(scene,now+32);
        const labels=[...scene.querySelectorAll<HTMLElement>(
            '.sector-wanderer-label,.sector-wanderer-bubble,.continuous-world-peer > .sector-peer-label,.sector-self-label')]
            .filter(label=>label.offsetParent&&label.parentElement!.style.visibility!=='hidden');
        if(!labels.length)return;
        const viewport=scene.getBoundingClientRect();
        if(viewport.width<=8 || viewport.height<=8)return;
        const bounds=new DOMRect(viewport.x+4,viewport.y+4,viewport.width-8,viewport.height-8);
        const bodies=new Map<HTMLElement,DOMRect>();
        const bodyFor=(actor:HTMLElement)=>{
            if(!bodies.has(actor))bodies.set(actor,actorRect(actor));
            return bodies.get(actor)!;
        };
        const entries=labels.map(label=>{
            const prior=shifts.get(label)??{x:0,y:0},rect=label.getBoundingClientRect(),body=bodyFor(label.parentElement!);
            const rank=label.classList.contains('sector-wanderer-bubble')?3:label.classList.contains('sector-self-label')?0:
                label.classList.contains('sector-peer-label')?2:1;
            return {label,rank,prior,body,rect:{x:rect.x-prior.x,y:rect.y-prior.y,width:rect.width,height:rect.height}};
        });
        const onScreen=(box:DOMRect)=>box.width>0&&box.height>0&&box.right>bounds.left&&box.left<bounds.right&&box.bottom>bounds.top&&box.top<bounds.bottom;
        const visible=entries.filter(({body})=>onScreen(body));
        // The player still occupies space when their own label is switched off.
        const self=scene.querySelector<HTMLElement>('.continuous-world-self');
        if(self)bodyFor(self);
        const occupied:Rect[]=[...bodies.values()].filter(onScreen);
        const fixed='.sector-ground-landmark-label,.sector-building-name,.sector-building-condition,.sector-village-entrance-name,.sector-village-entrance-action,.resource-world-node,.sector-life-point,[data-painted-name-clearance],[data-work-tool-clearance]';
        for(const node of scene.querySelectorAll<HTMLElement|SVGElement>(fixed+','+worldOverlaySelector)){
            if(node.closest('[hidden]')||(node instanceof SVGElement?getComputedStyle(node).visibility==='hidden':!node.offsetParent))continue;
            const box=node.getBoundingClientRect();
            if(onScreen(box))occupied.push(box);
        }
        // All geometry reads precede style writes. Names get first choice over
        // transient speech, with the most constrained people placed first.
        for(const entry of entries)if(!onScreen(entry.body)){
            entry.label.style.translate='';
            entry.label.style.visibility='hidden';
            entry.label.style.removeProperty('--bubble-pointer-left');
            delete entry.label.dataset.bubbleBelow;
            shifts.delete(entry.label);
        }
        const names=visible.filter(entry=>entry.rank<3);
        const density=new Map(names.map(entry=>[entry,names.filter(other=>other!==entry
            &&Math.abs(other.body.x-entry.body.x)<entry.rect.width/2+other.body.width+gap
            &&Math.abs(other.body.y-entry.body.y)<entry.rect.height*3).length]));
        visible.sort((a,b)=>a.rank-b.rank||(density.get(b)??0)-(density.get(a)??0));
        for(const entry of visible){
            const speech=entry.rank===3;
            const obstacles=speech?[...occupied.map(box=>({x:box.x-2,y:box.y-2,width:box.width+4,height:box.height+4})),
                {x:bounds.x,y:entry.body.y+gap,width:bounds.width,height:Math.max(0,entry.body.height-gap*2)}]:occupied;
            const shift=placeWandererLabel(entry.rect,bounds,obstacles,entry.prior,speech?undefined:entry.body);
            const box={...entry.rect,x:entry.rect.x+shift.x,y:entry.rect.y+shift.y};
            // Suppress a detached or obstructed caption until a local space opens.
            // The figure, its accessible name and the underlying hit target stay live.
            const distance=Math.hypot(Math.max(entry.body.left-box.x-box.width,box.x-entry.body.right,0),
                Math.max(entry.body.top-box.y-box.height,box.y-entry.body.bottom,0));
            const blocked=box.width>bounds.width||box.height>bounds.height||obstacles.some(other=>intersects(box,other))
                ||(!speech&&distance>Math.max(28,entry.body.height*1.2));
            entry.label.style.visibility=blocked?'hidden':'';
            if(blocked)continue;
            occupied.push(box);
            if(shift.x!==entry.prior.x||shift.y!==entry.prior.y)entry.label.style.translate=`${shift.x}px ${shift.y}px`;
            if(speech){
                const pointer=Math.max(8,Math.min(entry.rect.width-8,entry.body.x+entry.body.width/2-entry.rect.x-shift.x));
                entry.label.style.setProperty('--bubble-pointer-left',`${pointer}px`);
                entry.label.dataset.bubbleBelow=String(entry.rect.y+shift.y>=entry.body.bottom);
            }
            shifts.set(entry.label,shift);
        }
    });
}
