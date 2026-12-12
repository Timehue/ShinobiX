import type { WorldChunk, WorldPoint } from '../../../shared/continuous-world-space';
import { figureGroundPosition, observeFigureGroundPositions } from './figure-ground-position';
import { dayCycleDisabled, skyNow, type SkyState } from './day-cycle';

type View = { chunk: WorldChunk; x: number; y: number; tilePx: number };
type Paint = (target: () => CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number, foot: number) => void;
type State = { x?: number; y?: number; scale?: number; figureScale?: number; dpr?: number; revision?: number; wash?: string; surface?: HTMLCanvasElement };
export type WorldFigureHosts = { chunk: HTMLElement; marker: HTMLElement };
type Sky = Pick<SkyState, 'tint' | 'tintAlpha' | 'vignette'>;
type Wash = { key: string; tint: string; veil: number; dark: number; rim: number; vignette: number };

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const step = (value: number) => Math.round(value * 48) / 48;
/** The day/night veil (DayNightSky, `.on-floor`) washes the terrain canvas but sits
 * under the figures. A cover is a copy of that terrain drawn above the figure, so it
 * takes the same wash here; without it the copy shows as a bright box after dusk.
 * `u`,`v` are the cover's place in the view, 0..1, matching the veil's gradients. */
export function skyWashAt(sky: Sky | undefined, u: number, v: number): Wash | undefined {
    if (!sky) return undefined;
    const veil = step(sky.tintAlpha);
    const dark = step(sky.vignette * .66 * clamp01((Math.hypot((u - .5) / 1.2, (v - .08) / .9) - .4) / .6));
    const rim = step(sky.vignette * clamp01(1 - v / .26));
    if (!veil && !dark && !rim) return undefined;
    return { key: `${sky.tint}|${veil}|${dark}|${rim}`, tint: sky.tint, veil, dark, rim, vignette: sky.vignette };
}

/** Each figure carries only the piece of scenery between its body and the camera.
 * Keeping the cover inside its figure also keeps a nearer actor in front of it. */
export function worldActorForeground(canvas: HTMLCanvasElement, paint: Paint, hosts?: WorldFigureHosts,
    readSky: () => Sky | undefined = () => dayCycleDisabled() ? undefined : skyNow()) {
    const figures = hosts?.chunk.getElementsByClassName('sector-avatar-figure');
    const stopObserving = hosts && observeFigureGroundPositions();
    const others = new Map<HTMLElement, State>();
    const self: State = {};
    let sky: Sky | undefined, skyReadAt = -Infinity;
    function currentSky() {
        const now = Date.now();
        // The veil itself steps every few seconds and glides between steps.
        if (now - skyReadAt >= 1000 || now < skyReadAt) { sky = readSky(); skyReadAt = now; }
        return sky;
    }
    function release(state: State) {
        if (state.surface) {
            state.surface.remove();
            state.surface.width = state.surface.height = 0;
            state.surface = undefined;
        }
    }
    function update(view: View, foot: WorldPoint, dpr: number, revision: number, state: State, host?: HTMLElement, figureScale = 1) {
        const px = view.tilePx, scale = px * dpr;
        const x = view.x + (foot.x - view.chunk.x) * px, y = view.y + (foot.y - view.chunk.y) * px;
        const halfWidth = .72 * figureScale, aboveFoot = 1.35 * figureScale;
        if (x + halfWidth*px < 0 || y + .07*px < 0 || x - halfWidth*px > canvas.width/dpr || y - aboveFoot*px > canvas.height/dpr) {
            release(state);
            state.x = undefined;
            return;
        }
        const wash = skyWashAt(currentSky(), x / (canvas.width/dpr), (y - aboveFoot*px/2) / (canvas.height/dpr));
        const same = state.x===foot.x && state.y===foot.y && state.scale===scale && state.figureScale===figureScale && state.dpr===dpr && state.revision===revision && state.wash===wash?.key;
        if (same && (host || !state.surface)) return;
        const left = foot.x - halfWidth, top = foot.y - aboveFoot, right = foot.x + halfWidth, bottom = foot.y + .07;
        // Pixel-align the crop on the same world grid as the painted terrain.
        const l = Math.floor(left*scale), t = Math.floor(top*scale);
        const cropWidth = Math.ceil(right*scale)-l, cropHeight = Math.ceil(bottom*scale)-t;
        // A fractional step moves the crop by a pixel. Keep the backing store
        // at its maximum size for this zoom to avoid reallocating it on foot.
        const w = Math.ceil(2*halfWidth*scale)+1, h = Math.ceil((aboveFoot+.07)*scale)+1;
        const offsetX = l/dpr - foot.x*px, offsetY = t/dpr - foot.y*px;
        const position = (surface: HTMLCanvasElement) => {
            surface.style.transform = `translate(${host ? offsetX : x+offsetX}px,${host ? offsetY : y+offsetY}px)`;
        };
        if (same) {
            if (!host && state.surface) position(state.surface);
            return;
        }
        Object.assign(state,{x:foot.x,y:foot.y,scale,figureScale,dpr,revision,wash:wash?.key});
        let context: CanvasRenderingContext2D | undefined;
        // The painting asks for a context only when a decoded upright actually overlaps this figure.
        paint(() => {
            if (context) return context;
            let surface = state.surface;
            if (!surface) {
                state.surface = surface = document.createElement('canvas');
                surface.setAttribute('aria-hidden','true');
                surface.className = 'world-actor-cover';
                surface.style.left = host ? '50%' : '0';
                surface.style.top = host ? '100%' : '0';
                if (host) host.appendChild(surface);
                else canvas.insertAdjacentElement('afterend',surface);
            }
            if (surface.width!==w) surface.width=w;
            if (surface.height!==h) surface.height=h;
            const cssWidth = `${w/dpr}px`, cssHeight = `${h/dpr}px`;
            if (surface.style.width!==cssWidth) surface.style.width=cssWidth;
            if (surface.style.height!==cssHeight) surface.style.height=cssHeight;
            position(surface);
            context=surface.getContext('2d')!;
            context.setTransform(1,0,0,1,0,0); context.clearRect(0,0,w,h);
            context.setTransform(scale,0,0,scale,-l,-t);
            return context;
        },left,top,right,bottom,foot.y+.025);
        if (!context) release(state);
        else if (wash) {
            // Same order as the veil: colour wash, dark vignette, then the tinted top rim.
            context.setTransform(1,0,0,1,0,0);
            context.globalCompositeOperation='source-atop';
            if (wash.veil) { context.globalAlpha=wash.veil; context.fillStyle=wash.tint; context.fillRect(0,0,w,h); }
            {
                // The veil's own gradients, placed where this cover sits in the view, so a wide
                // cover near the screen edge darkens across its width exactly as the ground does.
                const viewWidth=canvas.width, viewHeight=canvas.height, originX=x*dpr+l-foot.x*scale, originY=y*dpr+t-foot.y*scale;
                context.globalAlpha=1;
                if (wash.dark) {
                    context.setTransform(1.2*viewWidth,0,0,.9*viewHeight,.5*viewWidth-originX,.08*viewHeight-originY);
                    const shade=context.createRadialGradient(0,0,.4,0,0,1);
                    shade.addColorStop(0,'rgba(4,6,16,0)'); shade.addColorStop(1,`rgba(4,6,16,${.66*wash.vignette})`);
                    context.fillStyle=shade; context.fillRect(-9,-9,18,18);
                    context.setTransform(1,0,0,1,0,0);
                }
                if (wash.rim) {
                    const glow=context.createLinearGradient(0,-originY,0,.26*viewHeight-originY);
                    glow.addColorStop(0,wash.tint); glow.addColorStop(1,wash.tint+'00');
                    context.globalAlpha=wash.vignette; context.fillStyle=glow; context.fillRect(0,0,w,h);
                }
            }
            context.globalAlpha=1; context.globalCompositeOperation='source-over';
        }
        if (context && (cropWidth<w || cropHeight<h)) {
            // A neighbouring silhouette must never cover the extra backing pixel.
            context.setTransform(1,0,0,1,0,0);
            if (cropWidth<w) context.clearRect(cropWidth,0,w-cropWidth,h);
            if (cropHeight<h) context.clearRect(0,cropHeight,w,h-cropHeight);
        }
    }
    return {
        draw(view: View, foot: WorldPoint, dpr: number, revision: number) {
            update(view,foot,dpr,revision,self,hosts?.marker);
            if (!hosts || !figures) return;
            for (const [element,state] of others) {
                if (!hosts.chunk.contains(element) || element.style.visibility==='hidden') {
                    release(state); others.delete(element);
                }
            }
            if (Number(hosts.chunk.dataset.worldChunk)!==view.chunk.sector) {
                for (const state of others.values()) release(state);
                others.clear();
                return;
            }
            for (const element of figures as HTMLCollectionOf<HTMLElement>) {
                const point=figureGroundPosition(element);
                if (!point || element.style.visibility==='hidden') continue;
                let state=others.get(element);
                if (!state) { state={}; others.set(element,state); }
                update(view,{x:view.chunk.x+point.col+.5,y:view.chunk.y+point.row+.5},dpr,revision,state,element,point.scale);
            }
        },
        dispose() {
            release(self);
            for (const state of others.values()) release(state);
            others.clear();
            stopObserving?.();
        },
    };
}
