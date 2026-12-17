import { AnimationMixer, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, OrthographicCamera, Scene, SkinnedMesh, Texture, Vector3, WebGLRenderer } from 'three';
import { GLTFLoader, MeshoptDecoder } from 'three-stdlib';
import { WARFRONT_PET_LOD_MANIFEST } from '../../generated/pet-warfront-lod-manifest';
import { stablePetModelPresentationBounds } from '../../lib/pet-model-bounds';

/** One transparent model frame is composited with the map's ordinary depth-sorted actors. */
export async function loadWildModel(template:string, signal:AbortSignal,pixels=160){
    const source=(template.startsWith('starter-')?'/pet-models/':'/pet-models/roster/')+template+'.glb';
    const entry=WARFRONT_PET_LOD_MANIFEST[source as keyof typeof WARFRONT_PET_LOD_MANIFEST];
    const response=await fetch(entry?.lodUrl??source,{signal});
    if(!response.ok)throw Error('Wild model unavailable');
    const data=await response.arrayBuffer();
    const loader=new GLTFLoader().setMeshoptDecoder(typeof MeshoptDecoder==='function'?MeshoptDecoder():MeshoptDecoder);
    const {scene:model,animations}=await loader.parseAsync(data,'/pet-models/roster/');
    let renderer:WebGLRenderer|undefined;
    const mixer=new AnimationMixer(model);
    function dispose(){
        mixer.stopAllAction();mixer.uncacheRoot(model);
        const textures=new Set<Texture>();
        model.traverse(node=>{
            if(!(node instanceof Mesh))return;
            node.geometry.dispose();
            if(node instanceof SkinnedMesh)node.skeleton.dispose();
            for(const material of [node.material].flat()){
                for(const value of Object.values(material))if(value instanceof Texture)textures.add(value);
                material.dispose();
            }
        });
        for(const texture of textures){
            texture.dispose();
            if(typeof ImageBitmap!=='undefined' && texture.source.data instanceof ImageBitmap)texture.source.data.close();
        }
        renderer?.dispose();renderer?.forceContextLoss();
    }
    if(signal.aborted){dispose();return;}
    try{
        renderer=new WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power',preserveDrawingBuffer:true});
        renderer.setSize(pixels,pixels,false);
        renderer.setClearColor(0,0);
        const scene=new Scene(),pivot=new Group();
        const {fit,groundY}=stablePetModelPresentationBounds(model);
        const center=fit.getCenter(new Vector3()),extent=fit.getSize(new Vector3());
        // The roster atlas carries the fur and feather colours. Use diffuse
        // daylight here; the small field stage has no arena reflection map.
        model.traverse(node=>{
            if(node instanceof Mesh)for(const surface of [node.material].flat()){
                if(surface instanceof MeshStandardMaterial)surface.metalness=0;
            }
        });
        model.position.x-=center.x;model.position.y-=groundY;model.position.z-=center.z;
        pivot.scale.setScalar(1/Math.max(extent.x,extent.y,extent.z,.01));pivot.add(model);scene.add(pivot);
        const sun=new DirectionalLight(0xffedd1,2.1);sun.position.set(-2,4,3);
        scene.add(new HemisphereLight(0xfff4df,0x797363,1.8),sun);
        const camera=new OrthographicCamera(-.85,.85,1.16,-.54,.01,10);
        camera.position.set(0,1.6,3.4);camera.lookAt(0,0,0);
        const idle=animations.find(clip=>clip.name==='idle'),walk=animations.find(clip=>clip.name==='walk');
        let previous=-Infinity,previousPose='';
        const canvas=renderer.domElement;
        signal.addEventListener('abort',dispose,{once:true});
        return (now:number,moving:boolean,facing:number,still:boolean,phase?:number)=>{
            if(!renderer || renderer.getContext().isContextLost())return;
            const pose=moving&&walk?walk:idle;
            if(pose && previousPose!==pose.name){mixer.stopAllAction();mixer.clipAction(pose).reset().play();previousPose=pose.name;}
            if(now-previous>=80 && (!still || previous===-Infinity || pivot.rotation.y!==facing)){
                pivot.rotation.y=facing;
                if(phase!==undefined&&pose)mixer.setTime(phase*pose.duration);
                else mixer.update(still?0:Math.min(.1,(now-previous)/1000));
                renderer.render(scene,camera);previous=now;
            }
            return canvas;
        };
    }catch(error){dispose();throw error;}
}
