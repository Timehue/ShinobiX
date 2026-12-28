import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import type { journeyPetArt } from './journey-follower';
import { PetModel3D, DEFAULT_PET_MODEL_FRAME, type PetModelFrame } from '../../components/PetModel3D';
import { RendererRetirement } from '../../components/RendererRetirement';
import { petCloseupPresentationModel, type PetCombatModelConfig } from '../../lib/pet-3d-models';
import { supportsPetWebGl2 } from '../../lib/pet-webgl-capability';
import { PET_VISUAL_QUALITY_PRESETS } from '../../lib/pet-visual-quality';
import { playPetSfx } from '../../lib/pet-sfx';

type ModelProps = { config: PetCombatModelConfig; angle: number; greeting: number; paused: boolean; ready: () => void };

function Companion({ config, angle, greeting, paused, ready }: ModelProps) {
    const frame = useRef({ ...DEFAULT_PET_MODEL_FRAME, faceX: 0, faceZ: 1, timeline: 0 });
    const last = useRef({ greeting, start: -10 });
    const { invalidate, gl } = useThree();
    useEffect(() => {
        ready();
        let timer: number | undefined;
        let visible = true;
        function refresh() {
            window.clearInterval(timer);
            if (!document.hidden && visible && !paused) timer = window.setInterval(invalidate, 1000 / 24);
        }
        const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; refresh(); });
        observer.observe(gl.domElement);
        document.addEventListener('visibilitychange', refresh);
        refresh();
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', refresh);
            observer.disconnect();
        };
    }, [gl, invalidate, paused, ready]);
    useFrame((_, delta) => {
        const pose = frame.current;
        if (!paused) pose.timeline += Math.min(.08, delta);
        if (last.current.greeting !== greeting) last.current = { greeting, start: pose.timeline };
        // Painted models carry a "greeting" clip. A model without one plays its idle.
        pose.motion = pose.timeline - last.current.start < 1.65 ? 'greeting' as PetModelFrame['motion'] : 'idle';
    }, -1);
    return <group scale={2.12 / config.targetHeight} rotation={[0, angle, 0]}>
        <PetModel3D config={config} frame={frame} quality={PET_VISUAL_QUALITY_PRESETS.low} showIdentity={false} silhouette="surface-ink"/>
    </group>;
}

export default function JourneyCompanionStage({ identity, portrait, fail }: {
    identity: ReturnType<typeof journeyPetArt>; portrait?: string; fail: () => void;
}) {
    const [ready, setReady] = useState(false);
    const [supported] = useState(() => supportsPetWebGl2());
    const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const [step, setStep] = useState(1);
    const [greeting, greet] = useState(0);
    const preview = useRef<HTMLDivElement>(null);
    const drag = useRef<{ id: number; start: number; angle: number } | null>(null);
    const { id, name, rarity, evolutionStage } = identity;
    const config = useMemo(() => petCloseupPresentationModel({ id, templateId:id, name, rarity, evolutionStage }),
        [id, name, rarity, evolutionStage]);
    const show = useCallback(() => setReady(true), []);
    useEffect(() => {
        if (ready) preview.current?.scrollIntoView({ block: 'nearest' });
    }, [ready]);
    useEffect(() => { if (!supported || !config) fail(); }, [supported, config, fail]);
    if (!supported || !config) return null;
    return <div className="pact-preview" ref={preview}>
        <div className="pact-stage" role="img" aria-label={name + ' in the field'}
            onPointerDown={event => {
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { id: event.pointerId, start: event.clientX, angle: step };
            }}
            onPointerMove={event => {
                if (drag.current?.id === event.pointerId) setStep(drag.current.angle + (event.clientX - drag.current.start) / 36);
            }}
            onLostPointerCapture={() => { drag.current = null; }}>
            {!ready && portrait && <img className="pact-preview-fallback" src={portrait} alt=""/>}
            <Canvas frameloop="demand" dpr={[1, 1.5]} gl={{antialias:true,alpha:true,powerPreference:'low-power'}}
                camera={{ position:[0,1.55,6.5], fov:28 }}
                onCreated={({camera,gl})=>{
                    camera.lookAt(0,1.15,0);
                    gl.domElement.addEventListener('webglcontextlost', fail, { once:true });
                }}>
                <RendererRetirement/>
                <hemisphereLight intensity={1.8} color="#fff5db" groundColor="#8e96a5"/>
                <directionalLight position={[-3,5,4]} intensity={2.1}/>
                <Suspense fallback={null}>
                    <Companion config={config} angle={step * Math.PI / 4} greeting={greeting} paused={paused} ready={show}/>
                </Suspense>
            </Canvas>
        </div>
        {ready ? <div className="pact-model-controls">
            <button type="button" aria-label="Turn left" onClick={()=>setStep(s=>s-1)}>↶</button>
            <button type="button" onClick={()=>{
                setPaused(false);
                greet(n=>n+1);
                playPetSfx('uiConfirm');
            }}>Greet</button>
            <button type="button" aria-label="Turn right" onClick={()=>setStep(s=>s+1)}>↷</button>
            <button type="button" onClick={()=>setPaused(!paused)}>{paused?'Play':'Pause'}</button>
        </div> : <p role="status">Meeting {name}…</p>}
    </div>;
}
