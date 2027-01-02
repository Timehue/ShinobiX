// Local review only. Exercises the production PetModel3D, including unkeyed joints.
/* eslint-disable react-refresh/only-export-components -- standalone local QA entry */
import { StrictMode, Suspense, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PetModel3D, DEFAULT_PET_MODEL_FRAME, type PetModelMotion } from './components/PetModel3D';
import { RendererRetirement } from './components/RendererRetirement';
import { petCombatModel } from './lib/pet-3d-models';
import { PET_VISUAL_QUALITY_PRESETS } from './lib/pet-visual-quality';
import { rawPetPool } from './data/pet-pool';
import { STARTER_PETS } from './data/starter-pets';
import { STARTER_EVOLUTIONS } from './data/pet-evolutions';

const params = new URLSearchParams(location.search);
const catalog = [...rawPetPool, ...STARTER_PETS.map(s => s.pet), ...STARTER_EVOLUTIONS];
const initialPet = catalog.find(p => p.id === params.get('pet')) ?? catalog.find(p => p.id === 'standard-10')!;
const quality = PET_VISUAL_QUALITY_PRESETS[params.get('quality') === 'low' ? 'low' : 'medium'];
const motions: PetModelMotion[] = ['idle', 'run', 'dash', 'windup', 'strike', 'recover', 'stagger', 'dodge', 'guard', 'rest', 'dead'];
function Fighter({ pet, motion, paused, victorious, sequence }: {pet: typeof initialPet; motion: PetModelMotion; paused: boolean; victorious: boolean; sequence: boolean}) {
    const config = useMemo(() => {
        const production = petCombatModel(pet)!;
        return params.has('original') ? { ...production, url: `/.tmp/pet-performance-originals/${new URL(production.url, location.origin).pathname.slice('/pet-models/'.length)}` }
            : params.has('performance') ? { ...production, url: `/.tmp/pet-performance-candidates${new URL(production.url, location.origin).pathname}` }
            : params.has('candidates') ? { ...production, url: `/.tmp/pet-skin-candidates/${new URL(production.url, location.origin).pathname.slice('/pet-models/'.length)}` }
            : params.has('battle') ? { ...production, url: production.url.replace('/pet-models/','/pet-models/warfront-lod/') } : production;
    }, [pet]);
    const frame = useRef({ ...DEFAULT_PET_MODEL_FRAME });
    const elapsed = useRef(0);
    const phrase = useRef({ motion, time: 0 });
    useFrame((state, delta) => {
        if (params.has('time')) {
            // A capture script may step `window.__petReviewTime` without reloading.
            const reviewTime = Number((window as { __petReviewTime?: number }).__petReviewTime ?? params.get('time'));
            elapsed.current = Number.isFinite(reviewTime) ? Math.max(0, reviewTime) : 0;
        }
        else if (!paused) elapsed.current += Math.min(delta, .05);
        if (phrase.current.motion !== motion) phrase.current = { motion, time: elapsed.current };
        // A capture script may also pin the facing, move and motion without a reload.
        const review = window as { __petReviewFace?: number; __petReviewMove?: string; __petReviewKind?: string; __petReviewCasting?: boolean; __petReviewMotion?: PetModelMotion };
        const age = elapsed.current - phrase.current.time, beat = age % 1.7;
        const shownMotion = review.__petReviewMotion ? review.__petReviewMotion : sequence ? beat < .38 ? 'windup' : beat < .64 ? 'strike' : beat < 1.15 ? 'recover' : 'idle' : motion;
        const progress = sequence ? beat < .38 ? beat / .38 : beat < .64 ? (beat - .38) / .26 : (beat - .64) / .51
            : age / (motion === 'windup' ? .38 : motion === 'strike' ? .26 : .51);
        state.gl.domElement.dataset.motion = shownMotion;
        state.gl.domElement.dataset.motionAge = String(age);
        Object.assign(frame.current, { motion: shownMotion, moving: shownMotion === 'run' || shownMotion === 'dash', speed: shownMotion === 'dash' ? 5 : 3,
            timeline: elapsed.current,
            // `face=<degrees>` turns the fighter (0 = toward the camera, 90 = profile).
            faceX: review.__petReviewFace !== undefined ? Math.sin(review.__petReviewFace * Math.PI / 180) : params.has('face') ? Math.sin(Number(params.get('face')) * Math.PI / 180) : params.get('view') === 'front' ? 0 : .7,
            faceZ: review.__petReviewFace !== undefined ? Math.cos(review.__petReviewFace * Math.PI / 180) : params.has('face') ? Math.cos(Number(params.get('face')) * Math.PI / 180) : params.get('view') === 'front' ? 1 : .7,
            contactPose: shownMotion === 'strike' || shownMotion === 'stagger',
            plantedStrike: sequence,
            // `move=<name>&kind=<kind>` picks the technique take a battle would.
            moveName: review.__petReviewMove ?? params.get('move') ?? undefined, moveKind: review.__petReviewKind ?? params.get('kind') ?? undefined,
            // `casting` marks an elemental cast, which plays the blast take.
            casting: review.__petReviewCasting ?? params.has('casting'),
            attackPhaseProgress: ['windup', 'strike', 'recover'].includes(shownMotion) ? Math.min(1, progress) : undefined, victorious });
    }, -1);
    return <PetModel3D config={config} frame={frame} quality={quality} element={pet.element} showIdentity={false} />;
}
function Probe({ petId }: { petId: string }) {
    useFrame(({ scene, gl }) => {
        const bones: Record<string, number[]> = {};
        let skinned = 0, atlases = 0;
        let skullVertices = 0, maxSkullDrift = 0;
        let muzzleVertices = 0, jawVertices = 0, maxMuzzleDrift = 0, maxJawDrift = 0;
        if (params.has('skullProbe')) scene.updateMatrixWorld(true);
        scene.traverse(object => {
            if (object instanceof THREE.Bone && !bones[object.name]) bones[object.name] = object.quaternion.toArray();
            if (!(object instanceof THREE.SkinnedMesh)) return;
            skinned++;
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            for (const material of materials) if ((material as THREE.MeshStandardMaterial).map?.image) atlases++;
            if (params.has('skullProbe') && petId === 'mythic-4') {
                object.skeleton.update();
                const headIndex = object.skeleton.bones.findIndex(b => b.name === 'head');
                if (headIndex < 0) return;
                const inverse = object.skeleton.bones[headIndex].matrixWorld.clone().invert();
                const position = object.geometry.attributes.position;
                const expected = new THREE.Vector3(), shown = new THREE.Vector3();
                for (let v = 0; v < position.count; v++) {
                    const y=position.getY(v), z=position.getZ(v);
                    const skull=y>=.16&&z>=.30;
                    // Independent anatomical landmarks, not the repair mask.
                    const muzzle=y>=.04&&y<=.15&&z>=.78;
                    const jaw=y>=-.16&&y<=.025&&z>=.75;
                    if (!skull&&!muzzle&&!jaw) continue;
                    expected.fromBufferAttribute(position, v).applyMatrix4(object.bindMatrix).applyMatrix4(object.skeleton.boneInverses[headIndex]);
                    object.getVertexPosition(v, shown).applyMatrix4(object.matrixWorld).applyMatrix4(inverse);
                    const drift=shown.distanceTo(expected);
                    if(skull){maxSkullDrift=Math.max(maxSkullDrift,drift);skullVertices++;}
                    if(muzzle){maxMuzzleDrift=Math.max(maxMuzzleDrift,drift);muzzleVertices++;}
                    if(jaw){maxJawDrift=Math.max(maxJawDrift,drift);jawVertices++;}
                }
            }
        });
        // `postureProbe`: world-space skinned bounds, so a KO can be measured
        // (lying = short and long) instead of judged from one camera angle.
        if (params.has('postureProbe')) {
            scene.updateMatrixWorld(true);
            const box = new THREE.Box3(), point = new THREE.Vector3();
            scene.traverse(object => {
                if (!(object instanceof THREE.SkinnedMesh) || !object.visible) return;
                object.skeleton.update();
                const position = object.geometry.attributes.position;
                const step = Math.max(1, Math.floor(position.count / 4000));
                for (let v = 0; v < position.count; v += step) box.expandByPoint(object.getVertexPosition(v, point).applyMatrix4(object.matrixWorld));
            });
            const boneY: Record<string, number> = {}, up = new THREE.Vector3();
            scene.traverse(object => {
                if (!(object instanceof THREE.Bone) || boneY[object.name] !== undefined) return;
                if (!/^(head|neck|chest|pelvis|spine)$/.test(object.name)) return;
                boneY[object.name] = object.getWorldPosition(up).y;
            });
            // World direction of the torso's geometry-space up (+Y) and length
            // axes through the pelvis/chest skinning transform.
            const torso: Record<string, number[]> = {};
            scene.traverse(object => {
                if (!(object instanceof THREE.SkinnedMesh) || torso.up) return;
                const m = new THREE.Matrix4(), q = new THREE.Quaternion(), r = new THREE.Matrix4();
                object.geometry.computeBoundingBox();
                const size = object.geometry.boundingBox!.getSize(new THREE.Vector3());
                const length = size.x > size.z * 1.1 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
                object.skeleton.bones.forEach((bone, i) => {
                    if (!/^(pelvis|hips|chest)$/i.test(bone.name)) return;
                    m.copy(object.matrixWorld).multiply(object.bindMatrixInverse).multiply(bone.matrixWorld).multiply(object.skeleton.boneInverses[i]).multiply(object.bindMatrix);
                    q.setFromRotationMatrix(r.extractRotation(m));
                    torso[`${bone.name}Up`] = new THREE.Vector3(0, 1, 0).applyQuaternion(q).toArray().map(n => +n.toFixed(2));
                    torso[`${bone.name}Len`] = length.clone().applyQuaternion(q).toArray().map(n => +n.toFixed(2));
                });
                torso.up = [1];
                const si = object.geometry.getAttribute('skinIndex'), sw = object.geometry.getAttribute('skinWeight'), p = new THREE.Vector3();
                let low = Infinity;
                for (let v = 0; v < si.count; v += 7) {
                    let best = 0, bone = -1;
                    for (let k = 0; k < 4; k++) if (sw.getComponent(v, k) > best) { best = sw.getComponent(v, k); bone = si.getComponent(v, k); }
                    if (!/^(pelvis|hips|spine\d*|chest)$/i.test(object.skeleton.bones[bone]?.name ?? '')) continue;
                    low = Math.min(low, object.getVertexPosition(v, p).applyMatrix4(object.matrixWorld).y);
                }
                torso.torsoMinY = [+low.toFixed(2)];
                torso.parentY = [+(object.parent?.getWorldPosition(new THREE.Vector3()).y ?? 0).toFixed(2)];
            });
            if (!box.isEmpty()) gl.domElement.dataset.posture = JSON.stringify({ minY: box.min.y, height: box.max.y - box.min.y, spanX: box.max.x - box.min.x, spanZ: box.max.z - box.min.z, boneY, torso });
        }
        gl.domElement.dataset.bones = JSON.stringify(bones);
        if (params.has('koProbe')) {
            // World-space pelvis and chest positions: a KO body that turns on
            // the floor, or stands back up, shows up here frame by frame.
            const world: Record<string, number[]> = {};
            scene.traverse(object => {
                if (object instanceof THREE.Bone && /^(pelvis|chest|head)$/.test(object.name) && !world[object.name]) {
                    world[object.name] = object.getWorldPosition(new THREE.Vector3()).toArray().map(v => +v.toFixed(2));
                }
            });
            gl.domElement.dataset.koProbe = JSON.stringify(world);
        }
        gl.domElement.dataset.renderCalls = String(gl.info.render.calls);
        gl.domElement.dataset.renderTriangles = String(gl.info.render.triangles);
        gl.domElement.dataset.petReady = petId;
        gl.domElement.dataset.skinned = String(skinned);
        gl.domElement.dataset.atlases = String(atlases);
        if (params.has('skullProbe')) {
            gl.domElement.dataset.skullVertices = String(skullVertices);
            gl.domElement.dataset.maxSkullDrift = String(maxSkullDrift);
            gl.domElement.dataset.muzzleVertices = String(muzzleVertices);
            gl.domElement.dataset.jawVertices = String(jawVertices);
            gl.domElement.dataset.maxMuzzleDrift = String(maxMuzzleDrift);
            gl.domElement.dataset.maxJawDrift = String(maxJawDrift);
        }
    });
    return null;
}
function Preview() {
    const [petId, setPetId] = useState(initialPet.id);
    const pet = catalog.find(p => p.id === petId)!;
    const config = petCombatModel(pet)!;
    const [motion, setMotion] = useState<PetModelMotion>((params.get('motion') as PetModelMotion) || 'idle');
    const [paused, setPaused] = useState(false);
    const [victorious, setVictorious] = useState(false);
    const [sequence, setSequence] = useState(params.has('sequence'));
    const [generation, setGeneration] = useState(0);
    return <main style={{height:'100dvh', background:'#101726', color:'#eef2ff', display:'flex', flexDirection:'column', fontFamily:'system-ui'}}>
        <div style={{padding:12, display:'flex', flexWrap:'wrap', gap:8, alignItems:'center'}}>
            <strong>{pet.name} · {config.visualId}</strong>
            <select aria-label="Pet" value={petId} onChange={e => {setPetId(e.target.value); setGeneration(g => g + 1);}}>{catalog.map(p => <option key={p.id} value={p.id}>{p.name} · {p.id}</option>)}</select>
            <select aria-label="Motion" value={motion} onChange={e => {setMotion(e.target.value as PetModelMotion); setVictorious(false); setSequence(false);}}>{motions.map(m => <option key={m}>{m}</option>)}</select>
            <button aria-pressed={sequence} onClick={() => {setSequence(s => !s); setVictorious(false); setGeneration(g => g + 1);}}>Attack sequence</button>
            <button onClick={() => {setSequence(false); setMotion('idle'); setVictorious(v => !v); setGeneration(g => g + 1);}}>Victory</button>
            <button onClick={() => setPaused(p => !p)}>{paused ? 'Resume' : 'Pause'}</button>
            <button onClick={() => setGeneration(g => g + 1)}>Reset rig</button>
        </div>
        <div style={{flex:1, minHeight:0}}><Canvas dpr={1} camera={params.has('close') ? { position:[0,params.has('high') ? 6 : 2.6,8.5], fov:38 } : { position:[0,3.5,window.innerWidth < 500 ? 17 : 11], fov:38 }} onCreated={({camera}) => camera.lookAt(0,params.has('close') ? 1 : 1.5,0)}>
            <RendererRetirement />
            <color attach="background" args={['#101726']}/><ambientLight intensity={1.4}/>
            <directionalLight position={[3,6,4]} intensity={2.2}/><directionalLight position={[-3,2,-3]} color="#8bc5ff" intensity={1.2}/>
            <Suspense fallback={null}><Fighter key={generation} pet={pet} motion={motion} paused={paused} victorious={victorious} sequence={sequence}/><Probe petId={petId}/></Suspense>
            <gridHelper args={[10,20,'#667085','#2b3547']}/>
            <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.01,0]}><planeGeometry args={[20,20]}/><meshStandardMaterial color="#202d40"/></mesh>
        </Canvas></div>
    </main>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Preview/></StrictMode>);
