import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";

import { RendererRetirement } from "../../components/RendererRetirement";
import { decorativeCanvasEvents } from "../../lib/decorative-canvas-events";
import { ContactShadows, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { DEFAULT_PET_MODEL_FRAME, PetModel3D, type PetModelFrame } from "../../components/PetModel3D";
import { supportsPetWebGl2 } from "../../lib/pet-webgl-capability";
import { petCombatModel } from "../../lib/pet-3d-models";
import { PetModelBoundary } from "../../components/PetModelBoundary";
import { PetCardSwap3D } from "../../components/PetCardSwap3D";
import { usePetSceneIsRecalling } from '../../components/PetSceneRecall';
import type { Pet } from "../../types/pet";
import "./intro-companion-3d.css";

type IntroCompanion3DProps = {
    pet: Pet;
    fallbackSrc: string;
    label: string;
    className?: string;
    hero?: boolean;
    closeUp?: boolean;
    enabled?: boolean;
};

// These taller starter silhouettes reach above their normalized idle bounds
// during several authored poses. Their shared camera must reserve headroom in
// every compact presentation: confirmation, companion handoff, and Academy guide.
const COMPANION_HEADROOM_IDS = new Set([
    "starter-fire",
    "starter-lightning",
    "starter-earth",
]);

// Read the same cached GLTF as PetModel3D, before it enters the renderer.
// A missing file can then be handled by the surrounding React boundary
// without the WebGL root reporting a page error for the caught load failure.
function CompanionCanvas({ modelUrl, ...props }: React.ComponentProps<typeof Canvas> & { modelUrl: string }) {
    useGLTF(modelUrl);
    return <Canvas {...props} />;
}

function ReadySignal({ onReady }: { onReady: () => () => void }) {
    useEffect(onReady, [onReady]);
    return null;
}

function CompanionCardCamera({ active, closeUp, needsHeadroom, reduced }: { active: boolean; closeUp: boolean; needsHeadroom: boolean; reduced: boolean }) {
    const lookY = useRef(active && !reduced ? 2.3 : needsHeadroom && !closeUp ? .84 : .92);
    const firstFrame = useRef(true);
    useFrame(({ camera }, delta) => {
        // Pull back for the physical paper above the companion, then return to
        // its established portrait framing once the seal has retired.
        if (camera instanceof THREE.PerspectiveCamera) {
            // Keep the full-body portrait in frame on narrow phone displays.
            const zoom = closeUp ? 1 : Math.min(1, camera.aspect / .76);
            if (zoom > 0 && camera.zoom !== zoom) {
                camera.zoom = zoom;
                camera.updateProjectionMatrix();
            }
        }
        const card = active && !reduced;
        const blend = reduced || firstFrame.current && !card ? 1 : 1 - Math.exp(-Math.min(delta, .1) * 12);
        firstFrame.current = false;
        camera.position.y = THREE.MathUtils.lerp(camera.position.y, card ? 3.2 : closeUp ? 1.62 : 1.65, blend);
        camera.position.z = THREE.MathUtils.lerp(camera.position.z, card ? 10.5 : closeUp ? 3.72 : needsHeadroom ? 4.85 : 4.35, blend);
        lookY.current = THREE.MathUtils.lerp(lookY.current, card ? 2.3 : needsHeadroom && !closeUp ? .84 : .92, blend);
        camera.lookAt(0, lookY.current, 0);
    }, -1);
    return null;
}

function CinematicPetModel({ pet, hero, onReady }: { pet: Pet; hero: boolean; onReady: () => () => void }) {
    const config = useMemo(() => petCombatModel(pet), [pet]);
    const isAvian = config?.profile === "avian";
    const frame = useRef<PetModelFrame>({
        ...DEFAULT_PET_MODEL_FRAME,
        faceX: 0.25,
        faceZ: 1,
        moveX: 0.25,
        moveZ: 1,
        victorious: hero,
    });

    useEffect(() => {
        frame.current.victorious = hero;
    }, [hero]);

    if (!config) return null;

    return (
        <>
            {/* Taller evolutions share the space reserved for the starter. */}
            <group position={[0, isAvian ? -0.05 : 0.03, 0]} scale={Math.min(1, 2.05 / config.targetHeight)}>
                <PetModel3D config={config} frame={frame} element={pet.element} showIdentity={false} />
            </group>
            <ReadySignal onReady={onReady} />
        </>
    );
}

export function IntroCompanion3D({
    pet,
    fallbackSrc,
    label,
    className = "",
    hero = false,
    closeUp = false,
    enabled = true,
}: IntroCompanion3DProps) {
    const [webGlAvailable] = useState(() => supportsPetWebGl2());
    const [readyModels, setReadyModels] = useState(0);
    const [failedVisual, setFailedVisual] = useState<string | null>(null);
    const recalling = usePetSceneIsRecalling();
    const [settledVisual, setSettledVisual] = useState<string | null>(null);
    const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    // A recall and the next summon can overlap. Retire only the model that
    // unmounted, so a late cleanup cannot hide its replacement.
    const handleReady = useCallback(() => {
        setReadyModels(count => count + 1);
        return () => setReadyModels(count => count - 1);
    }, []);
    const config = useMemo(() => petCombatModel(pet), [pet]);
    const companionVisualId = config?.identityVisualId ?? config?.visualId ?? pet.id;
    const visual = `${pet.id}:${companionVisualId}`;
    const renderModel = enabled && webGlAvailable && config !== null && failedVisual !== visual;
    const ready = renderModel && readyModels > 0;
    const showFallback = useCallback(() => {
        setFailedVisual(visual);
        setSettledVisual(null);
    }, [visual]);
    const needsHeadroom = COMPANION_HEADROOM_IDS.has(companionVisualId);
    const summoning = renderModel && settledVisual !== visual;
    const portrait = <img className="icx-companion-fallback" src={fallbackSrc} alt="" aria-hidden="true" />;
    const cameraOptions = useMemo(() => ({ position: [0, 3.2, 10.5] as [number, number, number], fov: closeUp ? 30 : needsHeadroom ? 42 : 37, near: .1, far: 30 }), [closeUp, needsHeadroom]);

    return (
        <div
            className={`icx-companion-render ${ready ? "is-model-ready" : ""} ${className}`}
            role="img"
            aria-label={label}
            data-pet-id={pet.id}
            data-pet-rarity={pet.rarity}
            data-pet-stage={pet.evolutionStage ?? "unset"}
            data-model-enabled={enabled ? "true" : "false"}
            data-model-visual={config?.visualId ?? "none"}
            data-summoning={summoning}
        >
            {renderModel ? (
                <PetModelBoundary onFail={showFallback}>
                    <Suspense fallback={<img className="icx-companion-fallback" style={{ opacity: 1 }} src={fallbackSrc} alt="" aria-hidden="true" />}>
                        {portrait}
                        <CompanionCanvas
                            modelUrl={config.url}
                            key={closeUp ? "close-up" : "full-body"}
                            className="icx-companion-canvas"
                            aria-hidden="true"
                            // Decorative and aria-hidden, and the `key` above flips mid-cinematic,
                            // so this Canvas fully remounts while the intro is still advancing.
                            // Without an events override R3F binds pointer listeners in onCreated
                            // against gl.domElement.parentNode, which is already null by then —
                            // an uncaught "Cannot read properties of null (reading
                            // 'addEventListener')" in a new player's very first session.
                            events={decorativeCanvasEvents}
                            dpr={[1, 2]}
                            flat
                            camera={cameraOptions}
                            gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}
                            onCreated={({ gl, camera }) => {
                                gl.setClearColor(new THREE.Color("#000000"), 0);
                                camera.lookAt(0, summoning && !reduced ? 2.3 : needsHeadroom && !closeUp ? 0.84 : 0.92, 0);
                            }}
                        >
                            <RendererRetirement />
                            <CompanionCardCamera active={summoning || recalling} closeUp={closeUp} needsHeadroom={needsHeadroom} reduced={reduced} />
                            <ambientLight intensity={1.15} color="#d8e7ff" />
                            <directionalLight position={[3.8, 5.5, 4.5]} intensity={1.9} color="#fff1d6" />
                            <directionalLight position={[-4, 3.2, -2.5]} intensity={0.62} color="#73c8ff" />
                            <pointLight position={[0, 1.2, 2.2]} intensity={0.28} distance={6} color="#fef3c7" />
                            <Suspense fallback={null}>
                                <PetCardSwap3D identity={visual} onComplete={() => setSettledVisual(visual)}>
                                    <CinematicPetModel pet={pet} hero={hero} onReady={handleReady} />
                                </PetCardSwap3D>
                                <ContactShadows key={settledVisual ?? 'preparing'} position={[0, .02, 0]} opacity={.62} scale={2.75} blur={1.65} far={3.2} frames={1} resolution={256} color="#020617" />
                            </Suspense>
                        </CompanionCanvas>
                    </Suspense>
                </PetModelBoundary>
            ) : portrait}
        </div>
    );
}
