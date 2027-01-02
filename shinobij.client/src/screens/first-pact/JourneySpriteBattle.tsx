import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { ShowdownEvent } from '../../../../shared/pet-showdown-contract';
import { fieldPetSheet } from '../../lib/field-pet';
import { companionDurations, companionFrame } from '../../lib/field-pet-motion';
import { showdownActionTargetId, showdownContactOutcome } from '../../lib/showdown-contact-vfx';
import { showdownAttackRhythm, showdownCastRelease } from '../../lib/pet-showdown-choreography';
import { roadApproach, roadGesture, roadSocket, roadStrikePose, type RoadActor } from './journey-strike';
import { PROJECTILE_SPRITES } from '../../lib/showdown-projectiles';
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
    const [idle] = companionDurations(id);
    const row = legacy ? Number(rear) : companionFrame(id,0,'idle',facing).row;
    return <span className="pact-cel" data-legacy={legacy || undefined}
        style={{'--row': row} as CSSProperties}>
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

function body(fighter: HTMLElement): RoadActor {
    const home = fighter.dataset.side === 'ally' ? 4 : 0;
    return {
        home, id: fighter.dataset.species ?? '', size: fighter.offsetWidth,
        x: fighter.offsetLeft, feet: fighter.offsetTop + fighter.offsetHeight * .97,
    };
}

// Keep the ground mark with the advancing fighter. Only change the painted
// tile when the gait reaches its next pose, even on a slow or fast replay.
function stride(source: HTMLElement, target: HTMLElement, action: Action, hitAt: number, effects: Animation[]) {
    const actor = body(source), victim = body(target);
    const path = roadApproach(actor, victim);
    const rhythm = showdownAttackRhythm({ ...action, superMove: action.super });
    const duration = hitAt / rhythm.contact;
    const melee = action.delivery === 'melee';
    const cel = source.querySelector<HTMLElement>('.pact-cel:not([data-legacy])');
    const image = cel?.querySelector('img');
    if (cel && image && image.naturalWidth > 0 && image.naturalWidth * 3 === image.naturalHeight) {
        const travel: Keyframe[] = [], tiles: Keyframe[] = [], centres: Keyframe[] = [];
        const {start, end} = roadGesture(rhythm, melee, path.direction !== actor.home);
        const span = end - start;
        const count = Math.max(48, Math.ceil(span * duration * .08));
        for (let i = 0; i <= count; i++) {
            const offset = i / count;
            const pose = roadStrikePose(actor, path, rhythm, start + span * offset, melee);
            travel.push({offset, zIndex: 3, transform: `translate(${pose.x}px,${pose.y}px) scale(${pose.scale})`});
            const transform = `translate(${-100 * pose.column / 8}%,${-100 * (pose.row - actor.home * 3) / 24}%)`;
            if (tiles.at(-1)?.transform !== transform) {
                tiles.push({offset, transform, easing: 'step-end'});
                centres.push({offset, translate: `${pose.shift.x * 100}% ${pose.shift.y * 100}%`, easing: 'step-end'});
            }
        }
        const options = {delay: start * duration, duration: span * duration};
        effects.push(image.animate(tiles, options), cel.animate(centres, options));
        if (melee) effects.push(source.animate(travel, options));
    }
    return { from: roadSocket(actor, path.direction, action), to: roadSocket(victim, victim.home), release: showdownCastRelease(rhythm) * duration };
}

function playExchange(field: HTMLElement, shot: HTMLElement, action: Action, hitAt: number) {
    const actors = Array.from(field.querySelectorAll<HTMLElement>('[data-fighter]'));
    const actor = (id?: string) => actors.find(a => a.dataset.fighter === id);
    const source = actor(action.actorId);
    if (!source || !source.offsetWidth) return;
    const target = actor(showdownActionTargetId(action));
    const effects: Animation[] = [];
    if (target && target !== source && action.delivery !== 'self') {
        const {from, to, release} = stride(source, target, action, hitAt, effects);
        if (action.delivery === 'ranged') {
            const start = `translate(${from.x}px,${from.y}px)`;
            const end = `translate(${to.x}px,${to.y}px)`;
            const gather = Math.min(release * .1, 175);
            const flight = hitAt - release;
            const art = PROJECTILE_SPRITES[action.element.toLowerCase()] ?? PROJECTILE_SPRITES.none;
            shot.style.color = ELEMENT_TINT[action.element] ?? '#ffe0a2';
            shot.style.setProperty('--bolt', 'url("' + art + '")');
            shot.style.setProperty('--angle', Math.atan2(to.y - from.y, to.x - from.x) + 'rad');
            const crest = `translate(${from.x + (to.x - from.x) * .2}px,${from.y + (to.y - from.y) * .2}px)`;
            effects.push(shot.animate([
                {transform:start + ' scale(.2)',opacity:0},
                {transform:start + ' scale(.16)',opacity:1,offset:gather / (gather + flight)},
                {transform:crest + ' scale(.82)',opacity:1,offset:(gather + flight * .25) / (gather + flight)},
                {transform:end + ' scale(1)',opacity:1},
            ],{delay:release - gather,duration:gather + flight}));
        }
    }
    for (const hit of action.targets) {
        const el = actor(hit.id);
        const effect = el?.querySelector<HTMLElement>('.pact-impact');
        if (!el || !effect || showdownContactOutcome(hit) === 'miss') continue;
        const element = /^(Fire|Earth|Wind|Water|Lightning)$/.test(action.element) ? action.element.toLowerCase() : 'impact';
        const art = hit.heal > 0 ? 'heal' : showdownContactOutcome(hit) === 'block' ? 'shield' : hit.damage ? element : null;
        if (!art) continue;
        const boost = action.super ? 1.28 : action.weight === 'heavy' ? 1.12 : .9;
        effect.style.backgroundImage = 'url("/combat-vfx/' + art + '.webp")';
        effects.push(effect.animate([
            {opacity:0,transform:'scale(.28)'},
            {opacity:.94,transform:'scale(' + boost + ')',offset:.22},
            {opacity:0,transform:'scale(' + (boost * 1.14) + ')'},
        ],{delay:hitAt,duration:Math.min(hitAt * .86, hit.heal || action.super ? 820 : 520)}));
        if (hit.damage > 0) effects.push(el.animate([
            {filter:'brightness(1.78)'}, {filter:'brightness(1)'}
        ],{delay:hitAt,duration:Math.min(240,hitAt*.42)}));
    }
    return () => effects.forEach(effect => effect.cancel());
}

/** The order deck, switch timing and damage numbers all come from the same
 * battle playback. Only the actors and scenery change on this stage. */
export default function JourneySpriteBattle({stage, players, rivals, commander, hover, reduced, action, hitAt, popups, pick, aim}: Props) {
    const field = useRef<HTMLDivElement>(null);
    const shot = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (action && !reduced && field.current && shot.current) {
            return playExchange(field.current, shot.current, action, hitAt);
        }
    }, [action, hitAt, reduced]);

    function team(actors: Actor[], rear: boolean) {
        return actors.map((actor,i)=>{
            const selected = commander===actor.id || hover===actor.id;
            const lane = actors.length === 1 ? (rear ? -20 : 20)
                : (i - (actors.length-1)/2) * (actors.length > 2 ? 29 : rear ? 34 : 22);
            const facing = rear ? Math.PI : 0;
            return <div key={actor.id} className="pact-fighter" data-fighter={actor.id} data-species={actor.species}
                data-side={rear?'ally':'rival'} data-selected={selected || undefined}
                data-guard={actor.guarding || undefined} data-ko={actor.ko || undefined}
                style={{left:(50+lane)+'%'}}>
                <Sprite key={facing} actor={actor} rear={rear} facing={facing}/>
                {actor.targetable && <button type="button" aria-label={'Choose '+actor.name+' on the field'}
                    onClick={()=>pick(actor.id)} onFocus={()=>aim(actor.id)} onBlur={()=>aim(null)}
                    onPointerEnter={()=>aim(actor.id)} onPointerLeave={()=>aim(null)}/>}
                <span className="pact-impact" aria-hidden="true" />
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
