import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { ShowdownEvent } from '../../../../shared/pet-showdown-contract';
import { fieldPetSheet } from '../../lib/field-pet';
import { companionDurations, companionFrame, petDirection } from '../../lib/field-pet-motion';
import { ELEMENT_TINT } from '../../components/pet-showdown/presentation-tokens';
import './JourneySpriteBattle.css';

type Actor = {
    id: string; name: string; species?: string; portrait: string;
    ko: boolean; guarding: boolean; targetable: boolean;
};
type Action = Extract<ShowdownEvent, { t: 'action' }>;
type Props = {
    stage: { bg: string; floor: string };
    players: Actor[]; rivals: Actor[];
    commander?: string; hover: string | null; reduced: boolean;
    action?: Action; hitAt: number;
    popups: { key: number; petId: string; text: string; cls: string }[];
    pick: (id: string) => void; aim: (id: string | null) => void;
};

// The visible paw, claw or belly sits at a different height in each pose.
// Read only the idle strip once, so every pose meets the same patch of earth.
// A running stride keeps its authored lift.
function plantFeet(image: HTMLImageElement, row: number) {
    const size = image.naturalWidth / 8;
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = size;
    const c = canvas.getContext('2d', {willReadFrequently:true});
    if (!c) return;
    let data: Uint8ClampedArray;
    try {
        c.drawImage(image, 0, row * size, canvas.width, size, 0, 0, canvas.width, size);
        data = c.getImageData(0, 0, canvas.width, size).data;
    } catch {
        return; // A remote sheet may allow display but block pixel reads.
    }
    const floor = image.closest<HTMLElement>('[data-fighter]')!;
    const gaps = [];
    let height = 0;
    for (let i = 0; i < 8; i++) {
        let top = size, bottom = -1;
        for (let y = 0; y < size; y++) {
            let pixels = 0;
            const start = (y * canvas.width + i * size) * 4;
            for (let x = 0; x < size; x++) {
                if (data[start + x * 4 + 3] >= 100 && ++pixels === 2) break;
            }
            if (pixels < 2) continue;
            top = Math.min(top, y);
            bottom = y;
        }
        // Keep deliberate flight. Grounded poses reach the lowest fifth
        // of the tile even when the tail or wings point towards the camera.
        if (bottom < size * .8) return;
        height = Math.max(height, bottom-top+1);
        gaps.push((size-1-bottom) / size);
    }
    floor.style.setProperty('--crest', (100 * height/size + 5) + '%');
    gaps.forEach((gap, i) => floor.style.setProperty('--feet' + i, (gap * 100 - 3) + '%'));
}

function Sprite({ actor, rear, facing }: { actor: Actor; rear: boolean; facing: number }) {
    const [legacy, setLegacy] = useState(false);
    const [failed, setFailed] = useState(false);
    const id = actor.species;
    if (failed || !id) return <img className="pact-substitute" src={actor.portrait} alt=""/>;
    const [idle,,run] = companionDurations(id);
    const row = legacy ? Number(rear) : companionFrame(id,0,'idle',facing).row;
    return <span className="pact-cel" data-legacy={legacy || undefined}
        style={{'--run': run+'ms', '--row': row, '--stride': row+2} as CSSProperties}>
        <img src={fieldPetSheet(id)} alt="" draggable={false} onError={()=>setFailed(true)}
            onLoad={async e => {
                const sheet = e.currentTarget;
                if (sheet.naturalWidth === sheet.naturalHeight) setLegacy(true);
                else {
                    try { await sheet.decode(); } catch { /* A cached frame can still be drawable. */ }
                    if (!sheet.isConnected) return;
                    plantFeet(sheet, row);
                }
                // Start both cycles together once their keyframes can resolve.
                sheet.parentElement!.style.setProperty('--idle', idle+'ms');
            }}/>
    </span>;
}

/** The order deck, switch timing and damage numbers all come from the same
 * battle playback. Only the actors and scenery change on this stage. */
export default function JourneySpriteBattle({stage, players, rivals, commander, hover, reduced, action, hitAt, popups, pick, aim}: Props) {
    const field = useRef<HTMLDivElement>(null);
    const shot = useRef<HTMLSpanElement>(null);
    useEffect(()=>{
        if (!action || reduced || !field.current || !shot.current) return;
        const actors = Array.from(field.current.querySelectorAll<HTMLElement>('[data-fighter]'));
        const source = actors.find(a=>a.dataset.fighter===action.actorId);
        if (!source) return;
        const target = actors.find(a=>action.targets.some(t=>t.id===a.dataset.fighter && !t.splash));
        const effects: Animation[] = [];
        const melee = target && target !== source && action.delivery === 'melee';
        const burst = Math.min(360,hitAt * .75);
        const delay = hitAt - burst;
        const sign = source.offsetLeft < field.current.clientWidth / 2 ? 1 : -1;
        const pose = (x: number,y: number) => 'translate('+x+'px,'+y+'px)';
        const rest = pose(0,0);
        const x = target ? target.offsetLeft-source.offsetLeft : 0;
        const y = target ? target.offsetTop + target.offsetHeight - source.offsetTop - source.offsetHeight : 0;
        const distance = Math.hypot(x,y);
        const reach = melee && distance ? Math.max(0, 1-source.offsetWidth*.53/distance) : 0;
        effects.push(source.animate([
            {transform:rest}, {transform:pose(-sign*6,2),offset:.17},
            {transform:pose(melee ? x*reach : sign*7,melee ? y*reach : -4),offset:.5}, {transform:rest}
        ],{delay,duration:2*burst,easing:'ease-in-out'}));
        let start: number | undefined;
        if (melee) {
            const cel = source.querySelector<HTMLElement>('.pact-cel:not([data-legacy])');
            // Depth is foreshortened on the road. Aim the stride at the chosen
            // rival, including when a partner crosses the field.
            const heading = petDirection(Math.atan2(x, y * 1.7));
            cel?.style.setProperty('--stride', String(heading*3+2));
            start = window.setTimeout(()=>{source.dataset.running='';},delay);
            effects[0].onfinish=()=>{delete source.dataset.running;};
        } else if (target && target !== source) {
            const trail = shot.current;
            trail.style.color = ELEMENT_TINT[action.element] ?? '#ffe0a2';
            effects.push(trail.animate([
                {transform:pose(source.offsetLeft,source.offsetTop+source.offsetHeight/2),opacity:1},
                {transform:pose(target.offsetLeft,target.offsetTop+target.offsetHeight/2),opacity:1},
            ],{delay,duration:burst,easing:'ease-in'}));
        }
        for(const hit of action.targets) {
            const el=actors.find(a=>a.dataset.fighter===hit.id);
            if(!el || !(hit.damage||hit.heal))continue;
            effects.push(el.animate([
                {filter:'brightness(1.9)',transform:pose(hit.damage ? sign*8 : 0,-4)},
                {filter:'brightness(1)',transform:rest}
            ],{delay:hitAt,duration:260,easing:'ease-out'}));
        }
        return ()=>{
            window.clearTimeout(start);
            delete source.dataset.running;
            effects.forEach(effect=>effect.cancel());
        };
    },[action, hitAt, reduced]);

    function team(actors: Actor[], rear: boolean) {
        return actors.map((actor,i)=>{
            const selected = commander===actor.id || hover===actor.id;
            const lane = actors.length === 1 ? (rear ? -20 : 20)
                : (i - (actors.length-1)/2) * (actors.length > 2 ? 29 : rear ? 34 : 22);
            const facing = rear ? Math.PI : 0;
            return <div key={actor.id} className="pact-fighter" data-fighter={actor.id}
                data-side={rear?'ally':'rival'} data-selected={selected || undefined}
                data-guard={actor.guarding || undefined} data-ko={actor.ko || undefined}
                style={{left:(50+lane)+'%'}}>
                <Sprite key={facing} actor={actor} rear={rear} facing={facing}/>
                {actor.targetable && <button type="button" aria-label={'Choose '+actor.name+' on the field'}
                    onClick={()=>pick(actor.id)} onFocus={()=>aim(actor.id)} onBlur={()=>aim(null)}
                    onPointerEnter={()=>aim(actor.id)} onPointerLeave={()=>aim(null)}/>}
                <span className="pact-float" aria-hidden="true">
                    {popups.filter(p=>p.petId===actor.id).map(p=><b key={p.key} data-kind={p.cls}>{p.text}</b>)}
                </span>
            </div>;
        });
    }

    return <div className="pact-sprite-battle" data-testid="pet-showdown-render-fallback"
        data-still={reduced || undefined} style={{backgroundImage:'url("'+stage.floor+'")'}}>
        <div className="pact-horizon" style={{backgroundImage:'url("'+stage.bg+'")'}}/>
        <div className="pact-lanes" ref={field} data-count={Math.max(players.length,rivals.length)}>
            {team(rivals,false)}{team(players,true)}
            <span className="pact-cast" ref={shot}/>
        </div>
    </div>;
}
