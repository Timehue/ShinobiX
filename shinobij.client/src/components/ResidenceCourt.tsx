import { useEffect, useMemo, useRef } from "react";
import { fieldPetContact, companionFrame, FIELD_PET_FRAMES, FIELD_PET_ROWS } from "../lib/field-pet-motion";
import { fieldPetSheet, courtPetPose } from "../lib/field-pet";
import { courtModel, type CourtPage } from "../lib/residence-model";
import { usePlayerGaits, useWorldModelArtBase } from "../lib/sector-obstacles";
import { isPlayerModel, type PlayerModel } from "../lib/player-model";
import type { StarterWorldModel } from "../../../shared/player-model-ref";
import { SceneAmbience } from "./SceneAmbience";
import { paths, poses, sceneFor, type Choice, type Station } from "../lib/residence-scenes";
import { practiceEffects, practicePose } from "../lib/residence-motion";

type Point = [number, number];
const center: Point = [47, 55];
const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], (a[1] - b[1]) / 1.5);
function starterSheets() {
    const images = new Map<string, HTMLImageElement>();
    return (name: string) => {
        const cached = images.get(name);
        if (cached) return cached;
        const image = new Image();
        image.src = paths + name + ".webp";
        images.set(name, image);
        return image;
    };
}
const elements: Record<string, string> = { Water: "#36bbf2", Earth: "#a4775c", Lightning: "#ae93fe", Fire: "#fc5737", Wind: "#a2e7dc" };
function Sprite({ starter, equipped, station, activity, pet, model: petModel }: { starter: StarterWorldModel; equipped?: PlayerModel; station?: Station; activity?: Choice; pet: string; model?: string }) {
    const petFeet = useRef({ x: 58, y: 61, heading: Math.PI / 4 });
    const petRef = useRef<HTMLSpanElement>(null);
    const drills = activity?.skill === "pet" || activity?.skill === "petTamer";
    const ref = useRef<HTMLCanvasElement>(null);
    const feet = useRef<Point>(center);
    const last = useRef<Station | undefined>(undefined);
    const skill = activity?.skill, element = activity?.element;
    const base = useWorldModelArtBase();
    const gaits = usePlayerGaits();
    const model = gaits && isPlayerModel(equipped) ? equipped : undefined;
    const sheet = useMemo(() => starterSheets(), []);
    const id = model?.assetId, revision = model?.version;
    const load = useMemo(() => base && id && revision ? courtModel(base, id, revision) : null, [base, id, revision]);
    const travel = useRef<CourtPage | undefined>(undefined);
    const practicePage = useRef<CourtPage | undefined>(undefined);
    const waiting = useRef(false);
    const redraw = useRef<(() => void) | null>(null);

    // A network reply must never reset the walk to a station or restart a drill.
    useEffect(() => {
        let active = true;
        travel.current = undefined;
        practicePage.current = undefined;
        redraw.current?.();
        void load?.("travel").then(page => {
            if (active && page) { travel.current = page; redraw.current?.(); }
        });
        return () => { active = false; };
    }, [load]);
    useEffect(() => {
        let active = true;
        practicePage.current = undefined;
        waiting.current = Boolean(load && skill);
        if (load && skill) void load(skill).then(page => {
            if (!active) return;
            waiting.current = false;
            practicePage.current = page;
            redraw.current?.();
        });
        return () => { active = false; };
    }, [load, skill]);
    useEffect(() => {
        const canvas = ref.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        const prefix = starter === "starter-two" ? "starter-two-" : "";
        const companion = petRef.current;
        const animal = companion?.querySelector("img");
        const start = performance.now();
        const flag = matchMedia("(prefers-reduced-motion: reduce)");
        const dest = station?.foot ?? center;
        const route: Point[] = [];
        if (last.current !== station && last.current) route.push(last.current.path);
        if (station && station !== last.current) route.push(station.path);
        route.push(dest);
        last.current = station;
        let frame = 0, previous = 0, elapsed = 0;
        function draw(time: number) {
            if (!canvas || !ctx) return;
            frame = requestAnimationFrame(draw);
            if (time - previous < 33 || document.hidden) return;
            const delta = Math.min(70, time - previous);
            previous = time;
            const still = flag.matches || document.documentElement.classList.contains("lite-fx");
            if (still) { feet.current = dest; route.length = 0; }
            while (route.length && distance(feet.current, route[0]) < .15) feet.current = route.shift()!;
            const next = route[0];
            const walking = !!next;
            let uphill = false, mirror = dest[0] > 50;
            const fast = walking && distance(feet.current, dest) > 26;
            if (next) {
                const [x, y] = feet.current;
                const fraction = Math.min(1, (fast ? .033 : .021) * delta / distance(feet.current, next));
                uphill = next[1] < y - .5;
                mirror = next[0] > x;
                feet.current = [x + (next[0] - x) * fraction, y + (next[1] - y) * fraction];
                elapsed = 0;
            } else elapsed += delta;
            const [x, y] = feet.current;
            // Wait in this outfit's idle pose while a new drill arrives. A failed
            // or unsupported activity can still use the saved starter.
            const settling = waiting.current && travel.current;
            if (settling) elapsed = 0;
            const action = walking || settling ? undefined : skill;
            const pose = action && !still ? practicePose(action, elapsed, !!practicePage.current) : null;
            if (companion && animal) {
                const clock = still ? 0 : Math.max(0, time - start);
                const target = courtPetPose(clock, drills);
                const at = petFeet.current;
                const dx = target.x - at.x, dy = target.y - at.y;
                const gap = Math.hypot(dx, dy / 1.5);
                const moving = !still && gap > .001;
                const step = moving ? Math.min(1, delta * .03 / gap) : 1;
                const heading = moving ? Math.atan2(dx, dy / 1.5) : drills ? -Math.PI / 4 : at.heading;
                petFeet.current = { x: at.x + dx * step, y: at.y + dy * step, heading };
                companion.style.left = petFeet.current.x + "%";
                companion.style.top = petFeet.current.y + "%";
                const catchBall = action === "pet" && pose?.frame === 7;
                const jump = drills && !moving && pose && (catchBall || pose.frame === 3 || pose.frame === 6) ? pose : null;
                const arc = jump ? Math.sin(Math.PI * jump.phase) : 0;
                const motion = arc > .1 ? "run" : moving ? "walk" : "idle";
                const cell = companionFrame(petModel ?? "", clock, motion, heading);
                const lift = arc * (catchBall ? 36 : 12);
                companion.style.translate = (catchBall ? -13 * arc : 0) + "% " + (-lift) + "%";
                const pivot = fieldPetContact(petModel ?? "", heading);
                companion.style.transform = `translate(${-100 * pivot.x}%, ${-100 * pivot.y}%)`;
                animal.style.transform = `translate(${-100 * cell.column / FIELD_PET_FRAMES}%, ${-100 * cell.row / FIELD_PET_ROWS}%)`;
            }
            const page = action ? practicePage.current : travel.current;
            if (action && !page) sheet(prefix + "reactions");
            const img = page?.image ?? sheet(action ? prefix + (pose && pose.frame >= 4 ? "reactions" : "practice")
                : starter + (walking ? fast ? "-step-v1" : "-walk-v1" : "-idle-v1"));
            if (!img.naturalWidth) return;
            const row = page
                ? action ? Number((pose?.frame ?? 0) >= 4) : fast ? 2 + Number(uphill) : Number(walking)
                : action ? poses[action] : Number(uphill);
            const offset = page && uphill && !fast ? 4 : 0;
            const size = img.naturalWidth / (fast || (page && !action) ? 8 : 4);
            const index = still ? 0 : walking ? Math.floor(time / (fast ? 80 : 129)) % (fast ? 8 : 4)
                : pose ? pose.frame % 4 : [0,1,2,3,2,1][Math.floor(elapsed / 200) % 6];
            canvas.style.left = x + "%";
            canvas.style.top = y + "%";
            canvas.style.width = ((11 + y * .035) * 1.5) + "%";
            ctx.clearRect(0,0,384,256);
            ctx.save();
            ctx.translate(64,0);
            if (mirror) { ctx.translate(256,0); ctx.scale(-1,1); }
            const edge = action ? 0 : 16;
            const source = page ? "equipped" : starter;
            if (canvas.dataset.model !== source) canvas.dataset.model = source;
            ctx.drawImage(img, (index + offset) * size, row * size, size, size, edge, edge * 2, 256 - edge * 2, 256 - edge * 2);
            if (!still && action && pose) {
                practiceEffects(ctx, action, pose.frame, pose.phase, elements[element ?? ""] ?? "#d7f6ff", page ? "starter-two" : starter, page?.tips);
            }
            ctx.restore();
            if (still && !walking) cancelAnimationFrame(frame);
        }
        function restart() {
            if (companion) companion.style.translate = "";
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(draw);
        }
        redraw.current = restart;
        flag.addEventListener("change", restart);
        restart();
        return () => { redraw.current = null; cancelAnimationFrame(frame); flag.removeEventListener("change", restart); if (companion) companion.style.translate = ""; };
    }, [starter, station, skill, element, pet, petModel, drills, sheet]);
    return <>
        {(pet || petModel) && <span ref={petRef} className={"rh-pet" + (drills ? " is-training" : "")}>
            <img key={petModel} className={petModel ? "rh-sheet" : ""} src={petModel ? fieldPetSheet(petModel) : pet}
                alt="" draggable={false} onError={event => {
                    const img = event.currentTarget;
                    if (img.classList.contains("rh-sheet") && pet) { img.className = ""; img.src = pet; }
                }} />
        </span>}
        <canvas ref={ref} className="rh-actor" data-starter={starter} width="384" height="256" aria-hidden="true" />
    </>;
}

export function ResidenceCourt({ stations, starter, equipped, village, current, preview, activity, select, cinematic, pet, model, hour, xpProgress }: {
    stations: Station[];
    starter: StarterWorldModel; equipped?: PlayerModel; village: string; current?: Station; preview?: Station; activity?: Choice; select: (station: Station) => void;
    cinematic: boolean; pet: string; model?: string; hour: number; xpProgress: number;
}) {
    const scene = sceneFor(village);
    const night = hour >= 19 || hour < 6;
    return <div className="rh-court" data-style={scene.style} data-night={night} data-place={scene.file}>
        <img className="rh-paint" alt="" draggable="false"
                srcSet={`/ui/menu-v1/residence-${scene.file}-512.webp 512w, /ui/menu-v1/residence-${scene.file}.webp 992w, ${scene.background} 1536w`}
                sizes="(max-width: 979px) 100vw, (max-width: 1479px) 66vw, 1536px"
                src={scene.background}
                onError={event => event.currentTarget.removeAttribute("srcset")} />
        {scene.layers.map(src => <img className="rh-paint" alt="" key={src} src={src} />)}
        <div className="rh-light" />
        <SceneAmbience biome={scene.file === "frostfang" ? "snow" : scene.file === "moonshadow" ? "shadow" : "forest"}
            weather={scene.file === "stormveil" ? "rain" : undefined} intensity={0.65} />
        <i className="rh-ring" aria-hidden="true" /><i className="rh-ring rh-late" aria-hidden="true" />
        <i className="rh-lamp" aria-hidden="true" /><i className="rh-lamp rh-east" aria-hidden="true" />
        <Sprite starter={starter} equipped={equipped} pet={pet} model={model} station={current} activity={activity} />
        {!cinematic && stations.map(s => {
            const live = current === s && !!activity;
            return <button type="button" key={s.name} aria-label={s.name + (s.social ? " · " + s.social : "")}
                aria-pressed={preview === s} aria-description={live ? "Practicing" : undefined}
                className={"rh-pin" + (live ? " is-live" : "")}
                data-edge={s.pin[0] < 25 ? "left" : s.pin[0] > 75 ? "right" : undefined}
                data-top={s.pin[1] < 25}
                style={{ left: s.pin[0] + "%", top: s.pin[1] + "%" }} onClick={() => select(s)}>
                <span className="rh-marker" aria-hidden="true">
                    <img src={s.icon} width="32" height="32" alt="" draggable={false} />
                    {live && <svg className="rh-xp-ring" viewBox="0 0 48 48" focusable="false">
                        <circle cx="24" cy="24" r="22" fill="none" stroke="#113a42" strokeWidth="4" />
                        <circle cx="24" cy="24" r="22" fill="none" pathLength="100" stroke="#87f8de"
                            strokeWidth="3" strokeDasharray="100" strokeDashoffset={100 * (1 - xpProgress)} />
                    </svg>}
                </span>
                <span className="rh-caption" aria-hidden="true">{s.social ?? s.name}</span>
            </button>;
        })}
    </div>;
}
