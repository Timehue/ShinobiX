// Reproduce the independently reviewed removal of Loam Marmot’s duplicate tail.
import {removePetSurfaceRegion} from './pet-surface-removal.mjs';
export async function repairLoamMarmotDuplicateTail(original){
return removePetSurfaceRegion(original,{
 expectedSha256:'8a9f82c8ac40aedbd389a63e9dd8a096f9b5dfffaac048d8a53dc354187f66ec',
 indicesName:'marmot-single-tail-indices',
 select({mesh,p,diffuse,info}){
  const removedVertices=new Set();
  for(let v=0;v<p.count;v++){
   const uv=mesh.geometry.attributes.uv,x=Math.max(0,Math.min(info.width-1,Math.round(uv.getX(v)*(info.width-1)))),y=Math.max(0,Math.min(info.height-1,Math.round(uv.getY(v)*(info.height-1)))),offset=(y*info.width+x)*info.channels,r=diffuse[offset],g=diffuse[offset+1],b=diffuse[offset+2],brown=r>g*1.15&&r>b*1.35;
   if(p.getX(v)<-.035&&p.getY(v)<-.44&&p.getZ(v)<.05&&brown)removedVertices.add(v);
  }
  return removedVertices;
 },
});
}
