import { DoubleSide, MeshBasicMaterial, type IUniform } from "three";

/** Soft, directional elemental surfaces for the fixed Warfront instance pools.
 * Local -Y leads the projectile; every surface is feathered before the quad
 * boundary. The caller supplies simulation time, including pause and rewind. */
export function warfrontEnergyMaterial(kind: number): MeshBasicMaterial {
    const material = new MeshBasicMaterial({ transparent: true,
        side: DoubleSide, depthWrite: false, toneMapped: false });
    material.defines = { USE_UV: "" };
    material.userData.replayTime = { value: 0 } satisfies IUniform<number>;
    material.customProgramCacheKey = () => `wfe-${kind}`;
    material.onBeforeCompile = shader => {
        shader.uniforms.wt = material.userData.replayTime;
        shader.vertexShader = `varying float wf;\n${shader.vertexShader}`.replace("#include <project_vertex>", `#include <project_vertex>
vec3 wn=normal;
#ifdef USE_INSTANCING
wn=mat3(instanceMatrix)*wn;
#endif
wf=abs(dot(normalize(normalMatrix*wn),normalize(-mvPosition.xyz)));`);
        shader.fragmentShader = `varying float wf;uniform float wt;\n${shader.fragmentShader}`.replace("#include <color_fragment>", `
#include <color_fragment>
vec2 q=vUv-.5;float t=wt;float n=sin(q.x*31.+sin(q.y*19.-t*7.))*sin(q.y*27.-t*11.);float a=0.;float h=0.;float e=1.-smoothstep(.39,.5,max(abs(q.x),abs(q.y)));
${kind === 0 ? `
float w=.09+.22*(.5-q.y);float p=1.-smoothstep(w*.2,w,abs(q.x+n*.045*(q.y+.5)));a=p*(1.-smoothstep(.2,.5,q.y+n*.09))*smoothstep(-.5,-.24,q.y);h=pow(max(0.,1.-length(vec2(q.x*4.,(q.y+.17)*3.))),2.);
` : kind === 1 ? `
// A curling lip and trailing drops on the sheltered side of the crest.
vec2 r=vec2(q.x*1.23,q.y+.085);
float d=length(r);
float foam=1.-smoothstep(.015,.043,abs(length(r+vec2(.035,.05))-.2));
float crest=(1.-smoothstep(.20,.315,d))*(.82+.18*n);
float spray=length((r-vec2(.18,.32+.03*sin(11.*t)))*vec2(1.8,1.));
a=max(crest,1.-smoothstep(.039,.092,spray));
h=foam*smoothstep(-.14,.12,r.x-r.y)+.38*pow(max(0.,1.-d*5.),2.);
diffuseColor.rgb*=mix(vec3(.18,.54,.88),vec3(1.),.5+.5*sin(23.*d+5.*t+n));
` : kind === 2 ? `
// Curved cutting edge, tapering out to opposite wing tips.
float l=q.y+.20-1.7*q.x*q.x;
float w=max(0.,1.-abs(q.x)*2.3);
float v=1.-smoothstep(.018,.066,abs(l-.085*w)-.045*w);
float g=1.-smoothstep(.01,.045,abs(l-.2+.035*n));
a=(v+g*.55)*smoothstep(0.,.22,w);
h=(1.-smoothstep(.005,.047,abs(l)))*.94;
` : kind === 3 ? `
// Broken shoulders behind the leading point. The warm seam and two
// trailing chips stay inside the same instance as the main shard.
vec2 r=q;
r.x+=.095*q.y+.015*sin(t*9.);
float edge=max(abs(r.x)*1.86-(r.y+.43)*.72,max(r.y+r.x*.42-.28,abs(r.x)*1.15+r.y-.415));
float chip=length((r-vec2(-.20,.31+.035*sin(8.*t)))*vec2(1.3,.9));
float fleck=length(r-vec2(.13,.36+.02*sin(9.*t)));
a=max(1.-smoothstep(-.01,.022,edge),1.-smoothstep(.024,.057,min(chip,fleck*1.45)));
float split=abs(r.x+.05-abs(r.y+.04)*.28+.014*sin(r.y*42.));
float plane=smoothstep(-.012,.012,r.x+r.y*.25);
diffuseColor.rgb*=mix(vec3(.28,.19,.12),vec3(1.,.72,.41),plane)*(.96+n*.09);
h=max(.87*(1.-smoothstep(.007,.029,split)),.5*smoothstep(-.037,-.002,edge));
` : kind === 4 ? `
float j=.07*sin(q.y*41.+floor(t*12.))+.035*sin(q.y*79.);float d=abs(q.x-j);a=exp(-d*25.)*(1.-smoothstep(.28,.49,abs(q.y)));h=exp(-d*100.);
` : `
float d=length(q);a=exp(-d*d*24.)*(1.-smoothstep(.3,.49,d));
`}
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.96,.84),clamp(h,0.,.9));diffuseColor.a*=clamp(a,0.,1.)*e*smoothstep(.05,.7,wf);if(diffuseColor.a<.008)discard;
`);
    };
    return material;
}
