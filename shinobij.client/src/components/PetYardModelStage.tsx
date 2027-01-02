import { memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { petPreviewAction, type PetPreviewCycle, type PetPreviewMove } from '../lib/pet-preview-motion';
import type { Pet } from '../types/pet';
import { petCloseupPresentationModel } from '../lib/pet-3d-models';
import { warfrontPetModelConfig } from '../lib/pet-warfront-model-lod';
import { PET_VISUAL_QUALITY_PRESETS } from '../lib/pet-visual-quality';
import { petHeroMoveStyle } from '../lib/pet-hero-moves';
import { petModelVariantSurface } from '../lib/pet-visual-variant';
import { petCareReaction, type PetAppearancePreview, type PetCareCue } from '../lib/pet-yard-interactions';
import { PetGroundMark } from './PetGroundMark';
import { PET_PREVIEW_HEIGHT, petPreviewCamera } from '../lib/pet-preview-camera';
import { PetCollarAura } from './PetCollarAura';
import { PetModel3D, DEFAULT_PET_MODEL_FRAME } from './PetModel3D';
import { RendererRetirement } from './RendererRetirement';

/** This isolated inspection canvas renders at most 24 animation frames/sec.
 * It stops scheduling frames when paused, offscreen, or in a hidden tab. */
function PreviewClock({ paused }: { paused: boolean }) {
    const { invalidate, gl, setFrameloop } = useThree();
    useEffect(() => {
        let timer: number | undefined;
        let inView = true;
        const sync = () => {
            if (timer !== undefined) window.clearInterval(timer);
            timer = undefined;
            setFrameloop(inView && !document.hidden ? 'demand' : 'never');
            if (inView && !document.hidden) invalidate();
            if (!paused && inView && !document.hidden) timer = window.setInterval(invalidate, 1000 / 24);
        };
        const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
            inView = entries[0]?.isIntersecting ?? false;
            sync();
        });
        observer?.observe(gl.domElement);
        document.addEventListener('visibilitychange', sync);
        sync();
        return () => {
            if (timer !== undefined) window.clearInterval(timer);
            observer?.disconnect();
            document.removeEventListener('visibilitychange', sync);
        };
    }, [paused, invalidate, gl, setFrameloop]);
    return null;
}

function Fighter({ pet, paused, turn, take, move, cycle = 'idle', onReady, careCue, baselineCareSerial, collarId, appearance }: {
    pet: Pet; paused: boolean; turn: number; take: number; move?: PetPreviewMove; cycle?: PetPreviewCycle; onReady: () => void;
    careCue?: PetCareCue; baselineCareSerial: number; collarId: string; appearance: PetAppearancePreview;
}) {
    const config = useMemo(() => warfrontPetModelConfig(petCloseupPresentationModel({ id: pet.id, templateId: pet.templateId,
        name: pet.name, evolutionStage: pet.evolutionStage, rarity: pet.rarity }), true),
        [pet.id, pet.templateId, pet.name, pet.evolutionStage, pet.rarity]);
    const frame = useRef({ ...DEFAULT_PET_MODEL_FRAME });
    const elapsed = useRef(0);
    const shot = useRef<{ zoom: number; aim: number } | null>(null);
    const phrase = useRef({ take, start: 0 });
    const care = useRef({ serial: baselineCareSerial, start: -100 });
    useEffect(onReady, [onReady]);
    useFrame((state, delta) => {
        if (!paused && !document.hidden) elapsed.current += Math.min(delta, .06);
        if (phrase.current.take !== take) phrase.current = { take, start: elapsed.current };
        if (careCue && care.current.serial !== careCue.serial) care.current = { serial: careCue.serial, start: elapsed.current };
        const age = elapsed.current - phrase.current.start;
        const reaction = careCue ? petCareReaction(careCue.kind, elapsed.current - care.current.start) : null;
        const action = petPreviewAction(cycle, take, age, move, reaction, config?.visualId);
        if (config) {
            // Hold the wider shot through the recovery blend. A quick pullback
            // gives way to a gentler push in as the pet settles.
            const takingAction = reaction?.active || (take > 0 && age < 1.65);
            const { size, camera } = state;
            const target = petPreviewCamera(config.visualId, size.width, size.height,
                takingAction ? 'move' : cycle === 'idle' ? 'idle' : 'travel');
            const prev = shot.current ?? target;
            const blend = paused ? 1 : 1 - Math.exp(-delta * (target.zoom < prev.zoom ? 22 : 7));
            const zoom = prev.zoom + (target.zoom - prev.zoom) * blend;
            const aim = prev.aim + (target.aim - prev.aim) * blend;
            shot.current = { zoom, aim };
            if (camera.zoom !== zoom) {
                camera.zoom = zoom;
                camera.updateProjectionMatrix();
            }
            camera.position.set(0, aim + target.rise, 10);
            camera.lookAt(0, aim, 0);
        }
        Object.assign(frame.current, action, {
            timeline: elapsed.current, faceX: 0, faceZ: 1, moveX: 0, moveZ: 1,
            moveStyle: petHeroMoveStyle({ petId: config?.visualId, petName: pet.name, move: action.moveName, kind: action.moveKind, profile: config?.profile }),
        });
        const canvas = state.gl.domElement;
        canvas.dataset.previewFrames = String(Number(canvas.dataset.previewFrames ?? 0) + 1);
        canvas.dataset.previewTime = String(elapsed.current);
        canvas.dataset.previewMotion = action.previewGait ?? action.motion;
        canvas.dataset.previewMove = action.moveName ?? '';
        canvas.dataset.previewCalls = String(state.gl.info.render.calls);
        canvas.dataset.previewTriangles = String(state.gl.info.render.triangles);
        canvas.dataset.previewModel = config?.url ?? '';
        canvas.dataset.previewCare = reaction?.active ? careCue?.kind ?? '' : '';
        canvas.dataset.previewCareSerial = String(care.current.serial);
        canvas.dataset.previewAppearance = appearance;
        canvas.dataset.previewCollar = collarId;
    }, -1);
    if (!config) return null;
    const surface = appearance === 'original' ? undefined : petModelVariantSurface(pet);
    return <><group scale={PET_PREVIEW_HEIGHT / config.targetHeight} rotation={[0, turn, 0]}>
        <PetModel3D config={config} frame={frame} element={pet.element} quality={PET_VISUAL_QUALITY_PRESETS.low}
            showIdentity={false} silhouette="surface-ink" surfaceTreatment={surface} />
    </group><PetCollarAura collarId={collarId} timeline={elapsed} /></>;
}

export const PetYardModelStage = memo(function PetYardModelStage({ pet, paused, turn, take, move, cycle, onFail, careCue, appearance, collarId, onRevealReady }: {
    pet: Pet; paused: boolean; turn: number; take: number; move?: PetPreviewMove; cycle?: PetPreviewCycle; onFail: () => void;
    careCue?: PetCareCue; appearance: PetAppearancePreview; collarId: string; onRevealReady?: () => void;
}) {
    const [ready, setReady] = useState(false);
    const onReady = useCallback(() => { setReady(true); onRevealReady?.(); }, [onRevealReady]);
    const config = petCloseupPresentationModel(pet);
    const [baselineCareSerial] = useState(careCue?.serial ?? 0);
    useEffect(() => { if (!config) onFail(); }, [config, onFail]);
    if (!config) return null;
    return <>
        {!ready && !onRevealReady && <p className="pet-yard-inspector-loading" role="status">Loading companion…</p>}
        <Canvas frameloop="demand" orthographic dpr={[1, 1.5]} shadows={false}
            gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
            camera={{ position: [0, 2.6, 10], zoom: 64 }}
            onCreated={({ camera, gl }) => {
                camera.lookAt(0, 1, 0);
                gl.domElement.addEventListener('webglcontextlost', onFail, { once: true });
            }}>
            <RendererRetirement />
            <PreviewClock paused={paused} />
            {!onRevealReady && <color attach="background" args={['#111b26']} />}
            <ambientLight intensity={1.65} />
            <directionalLight position={[3, 5, 4]} intensity={2} />
            <Suspense fallback={null}><Fighter pet={pet} paused={paused} turn={turn} take={take} move={move} cycle={cycle} careCue={careCue}
                baselineCareSerial={baselineCareSerial} appearance={appearance} collarId={collarId} onReady={onReady} /></Suspense>
            {!onRevealReady && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -.02, 0]} scale={[1.7, 1.35, 1]}>
                <PetGroundMark kind="shadow" color="#020509" opacity={.82} />
            </mesh>}
        </Canvas>
    </>;
}, (previous, next) => previous.paused === next.paused && previous.turn === next.turn && previous.take === next.take
    && previous.cycle === next.cycle && previous.move === next.move && previous.careCue === next.careCue && previous.appearance === next.appearance
    && previous.collarId === next.collarId && previous.onFail === next.onFail && previous.onRevealReady === next.onRevealReady
    // Server polling can replace a pet object without changing its model. Care
    // and equipment cues are separate props, so those actions still redraw.
    && previous.pet.id === next.pet.id && previous.pet.templateId === next.pet.templateId
    && previous.pet.name === next.pet.name && previous.pet.element === next.pet.element
    && previous.pet.evolutionStage === next.pet.evolutionStage && previous.pet.rarity === next.pet.rarity
    && previous.pet.paletteVariantId === next.pet.paletteVariantId);
