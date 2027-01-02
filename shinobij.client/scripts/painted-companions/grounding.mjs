import { Matrix4, Vector3 } from "three";

// Sample the actual soles, belly or flukes while authoring the rig. The
// result is one root translation in the clip. Runtime playback needs no
// collision detection, deformation or constraint solver.
export function supportPlane({joints,position,ids,fractions}){
    const unit=new Vector3(1,1,1);
    const bones=[...joints.values()];
    const rest=bones.map(({point:p})=>new Matrix4().makeTranslation(-p.x,-p.y,-p.z));
    const matrices=bones.map(()=>new Matrix4());
    return (pose,air=0)=>{
        const rows=bones.map(({name},i)=>{
            const {p,q}=pose.world(name);
            return matrices[i].compose(p,q,unit).multiply(rest[i]).elements;
        });
        let floor=Infinity;
        for(let i=0,k=0;i<position.length;i+=3,k+=4){
            let y=0;
            for(let a=k;a<k+4;a++){
                const weight=fractions[a];
                if(!weight)continue;
                const m=rows[ids[a]];
                y+=weight*(m[1]*position[i]+m[5]*position[i+1]+m[9]*position[i+2]+m[13]);
            }
            floor=Math.min(floor,y/255);
        }
        const {p,q}=pose.world("root");
        p.y+=air-floor;
        pose.set("root",q,p);
        return pose.frame;
    };
}
