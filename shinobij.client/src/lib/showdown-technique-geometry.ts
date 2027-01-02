import * as THREE from 'three';

/** Keep the rock pulled up at charge visible all the way to contact. The
 * painted core follows the actual lob, with an irregular mantle of rotating
 * plates and smaller pieces falling away across the wake. Reuse the same
 * instances for the windup, flight and broken paving on impact. */
export function carrySignatureStone(
    shards: THREE.InstancedMesh,
    pose: THREE.Object3D,
    shot: { x: number; y: number; z: number; dirX: number; dirZ: number; progress: number },
    detail: number,
) {
    const p = shot.progress, size = THREE.MathUtils.smoothstep(p, 0, .19);
    shards.visible = detail > 0 && size > .001;
    if (!shards.visible) return;
    shards.count = Math.min(shards.instanceMatrix.count, 7 + 4 * detail);
    for (let i = 0; i < shards.count; i++) {
        const core = !i, shell = i < 7;
        const spin = p * 8 + (shell ? i * Math.PI / 3 : i * 2.4);
        const drift = shell ? 0 : (p * 1.7 + i * .382) % 1;
        const r = size * (core ? 0 : shell ? .29 : .39 + .38 * drift);
        const lateral = r * Math.cos(spin);
        const behind = size * (shell ? .09 * (i % 2) : .2 + 1.39 * drift);
        pose.position.set(
            shot.x - shot.dirX * behind - shot.dirZ * lateral,
            shot.y + r * Math.sin(spin) - .67 * drift * drift * size,
            shot.z - shot.dirZ * behind + shot.dirX * lateral,
        );
        pose.rotation.set(spin * .67, i + p * 6, -spin);
        const scale = size * (core ? .39 : shell ? .17 + i % 3 * .04 : .147 * Math.sin(drift * Math.PI));
        pose.scale.set(scale * 1.12, scale, scale);
        pose.updateMatrix();
        shards.setMatrixAt(i, pose.matrix);
    }
    shards.instanceMatrix.needsUpdate = true;
}

// Carve short, asymmetric flakes. Every copy of a shared corner must
// move identically, including the split vertices at the UV seam.
export function stoneFragment(radius = 1) {
    const geometry = new THREE.IcosahedronGeometry(1, 1);
    const { position, uv } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
        const fault = .9 + .13 * Math.sin(6.3 * x + 3.1 * z) + .07 * Math.sin(7.4 * y + x);
        const bevel = Math.max(-.69, Math.min(.73, y + x * .24 - z * .13));
        position.setXYZ(i, radius * (fault * x + .18 * y), radius * (bevel + .1 * z), radius * z * fault);
        // The ochre and jade stratum on the shared painted plate. Stay
        // inside the tile even when a small shard selects a coarser mip.
        uv.setXY(i, .5 + .122 * x + .061 * z, .625 + .092 * y - .032 * z);
    }
    geometry.computeVertexNormals();
    return geometry;
}

/** Keep every shard inside the growing stream. The lane's origin follows
 * the animated casting point and local +Z leads to the target. Recycle the
 * chips as they shrink away at either end. Frozen time holds a still pose. */
export function updateStoneStream(
    chips: THREE.InstancedMesh, pose: THREE.Object3D, length: number, width: number, time: number,
) {
    for (let i = 0; i < chips.count; i++) {
        const progress = (i * .618034 + time * 1.85) % 1;
        const lane = .06 + .88 * progress;
        // Keep the angular step independent of the spacing along the lane.
        // Otherwise most chips line up on one side as they spiral.
        const angle = i * 3.5 - time * 3.6 + lane * 4;
        const radius = Math.min(length * .2, width * (.067 + .93 * lane));
        const size = Math.min(width * (.19 + .065 * (i % 4)), length * .078)
            * Math.sin(progress * Math.PI);
        pose.position.set(radius * Math.cos(angle), radius * Math.sin(angle), length * lane);
        pose.rotation.set(angle, i + time * 7, lane * 6 - time * 2);
        pose.scale.set(size, size * .82, size * 1.23);
        pose.updateMatrix();
        chips.setMatrixAt(i, pose.matrix);
    }
    chips.instanceMatrix.needsUpdate = true;
}

const VERTEX = `uniform float uElement,uStyle,uTime; varying vec2 vUv; varying vec3 vNormal; varying vec3 vView;
void main(){ vUv=uv; vec3 shape=position;
 if(uStyle<.5 && uElement>.5 && uElement<1.5)shape.xz*=mix(.19,.30,uv.y)/mix(.17,.8,uv.y);
 if(uStyle<.5 && uElement<.5){
   float a=uv.x*6.2831853;
   float flow=uv.y*17.-uTime*9.;
   float flare=smoothstep(.04,.82,uv.y);
   float rolls=.13*sin(a*3.+flow)+.16*sin(a*4.-flow*.67)+.11*cos(a+flow*1.54);
   shape.xz*=1.+(.16+.84*flare)*rolls;
   shape.xz+=flare*vec2(.063*cos(flow*.51),.117*sin(flow*.67));
   if(uStyle<0.)shape.xz+=uv.y*vec2(.46*sin(flow*.42),.67*cos(flow*.33));
 }
 vec4 p=modelViewMatrix*vec4(shape,1.); vNormal=normalize(normalMatrix*normal); vView=normalize(-p.xyz); gl_Position=projectionMatrix*p; }`;
const FRAGMENT = `uniform float uTime,uOpacity,uElement,uStyle; uniform vec3 uTint;
varying vec2 vUv; varying vec3 vNormal,vView;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
void main(){
 vec2 p=vUv; float n=noise(vec2(p.x*12.,p.y*7.-uTime*6.));
 float f=n*.65+noise(vec2(p.x*25.,p.y*16.-uTime*10.))*.35;
 float edge=smoothstep(0.,uStyle < .5 ? .012 : .07,p.y)*(1.-smoothstep(.82,1.,p.y));
 float facing=smoothstep(.0,.32,abs(dot(normalize(vNormal),normalize(vView))));
 vec3 col=uTint; float a=.8;
 if(uElement<.5){
   float curl=sin(12.*p.y-uTime*6.+p.x*18.85)*.28+f;
   float streak=noise(vec2(17.*p.x+curl,4.*p.y-uTime*5.));
   float lick=smoothstep(.23,.82,streak*.72+f*.41);
   float rim=1.-smoothstep(.17,.94,abs(dot(normalize(vNormal),normalize(vView))));
   float heat=streak*.48+f*.44+.22*(1.-p.y)-.26*rim;
   col=mix(vec3(.55,.009,.002),vec3(1.,.086,.002),smoothstep(.12,.43,heat));
   col=mix(col,vec3(1.,.44,.012),smoothstep(.42,.56,heat));
   col=mix(col,vec3(1.,.89,.39),smoothstep(.58,.72,heat));
   edge*=1.-smoothstep(.52+.38*lick,.74+.26*lick,p.y);
   a=smoothstep(.16,.61,f+(.72-p.y)*.31+.14*lick);
   if(uStyle<0.)a*=smoothstep(0.,.15,p.y)*smoothstep(.16,.76,.52*f+.64*lick-.37*p.y);
 }else if(uElement<1.5){
   float flow=pow(.5+.5*sin(p.x*44.+p.y*24.-uTime*18.+n*3.),5.);
   col=mix(vec3(.015,.17,.4),vec3(.11,.65,.85),f);
   col=mix(col,vec3(.8,.96,1.),flow*.78); a=.7+flow*.25;
 }else if(uStyle<.5 && uElement>2.5 && uElement<3.5){
   float grit=noise(vec2(27.*p.x,9.*p.y-uTime*7.));
   float vein=abs(sin(15.708*p.x+5.*p.y+f*2.1-uTime*.75));
   float seam=1.-smoothstep(.08,.45,vein);
   float dust=smoothstep(.18,.78,grit*.42+f*.58);
   col=mix(vec3(.18,.083,.044),vec3(.94,.52,.138),dust);
   col=mix(col,vec3(1.,.82,.39),seam);
   a=(.19+.45*dust+.32*seam)*smoothstep(.1,.42,dust+seam);
 }else{
   float band=pow(.5+.5*sin(p.x*30.+p.y*18.-uTime*8.+n),3.);
   a=band*(.45+f*.5); col=mix(uTint,vec3(.85,.97,1.),band*.6);
 }
 if(uStyle>2.5){float swirl=pow(.5+.5*sin(p.x*18.+p.y*17.-uTime*4.+n*2.),6.);a=swirl*smoothstep(.28,.75,f)*.7;col=mix(uTint,vec3(.87,.96,1.),.7);}
 if(uStyle>1.5 && uStyle<2.5){edge=smoothstep(0.,.08,p.x)*smoothstep(0.,.23,1.-p.x);a=.82;col=mix(uTint,vec3(1.),p.y*.55);}
 if(uStyle>1.5&&uStyle<2.5&&uElement>1.5&&uElement<2.5)a*=smoothstep(0.,.28,p.y)*smoothstep(0.,.28,1.-p.y)*(.35+f*.65);
 if(uStyle>.5 && uStyle<1.5){edge=1.; a=.7+f*.25;}
 if(uStyle>3.5){
   edge=1.;
   float facingArc=abs(dot(normalize(vNormal),normalize(vView)));
   float pulse=.8+.2*sin(p.x*23.-uTime*4.+n);
   a=pow(facingArc,4.)*pulse*.69;
   col=mix(uTint,vec3(.48,.41,1.),.22+.16*f);
 }
 gl_FragColor=vec4(col,a*edge*facing*uOpacity); if(gl_FragColor.a<.008)discard;
}`;

export function surface(style: number) {
    return new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: FRAGMENT,
        uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uElement: { value: 0 }, uStyle: { value: style }, uTint: { value: new THREE.Color() } },
        transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
}

/** Branches have width in world space and lie on the arena, so the quake
 * reads from oblique/portrait cameras instead of becoming a circular decal. */
export function fissures(widthScale = 1) {
    const vertices: number[] = [];
    const strip = (a: THREE.Vector3, b: THREE.Vector3, width: number) => {
        const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
        const x = -dz / len * width * widthScale, z = dx / len * width * widthScale;
        vertices.push(a.x+x,0,a.z+z,a.x-x,0,a.z-z,b.x+x,0,b.z+z, b.x+x,0,b.z+z,a.x-x,0,a.z-z,b.x-x,0,b.z-z);
    };
    for (let i = 0; i < 9; i++) {
        let prev = new THREE.Vector3();
        for (let j = 1; j <= 6; j++) {
            const a = i * 2.399 + Math.sin(i * 13 + j * 7) * .15;
            const next = new THREE.Vector3(Math.cos(a) * j * .48, 0, Math.sin(a) * j * .48);
            strip(prev, next, .055 * (1 - j / 9));
            if (j === 3 || j === 5) strip(next, new THREE.Vector3(next.x + Math.cos(a + .8) * .65, 0, next.z + Math.sin(a + .8) * .65), .025);
            prev = next;
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    return geometry;
}

/** Both ends of the spine land exactly on the aimed line. The fine
 * forks start on tube rings and taper inwards, so a second fighter
 * beside the target never looks like the recipient of a direct hit. */
export function boltGeometry(branch: number, halo = false) {
    const spine = new THREE.CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => {
        const edge = Math.min(1, i / 2, (24 - i) / 2);
        const x = .24 * Math.sin(i * 1.64) + .115 * Math.sin(i * 14.9);
        const z = .18 * Math.sin(i * 1.01) + .108 * Math.sin(i * 9.1);
        return new THREE.Vector3(edge * x, 7 * (1 - i / 24), edge * z);
    }), false, "catmullrom", .06);
    const steps = 72;
    let path = spine;
    if (branch) {
        const start = spine.getPointAt((branch === 1 ? 19 : 39) / steps);
        const side = branch === 1 ? 1 : -1;
        const points = Array.from({ length: 8 }, (_, i) => new THREE.Vector3(
            start.x + side * (.08 * i + .12 * Math.sin(i * 3.7)),
            start.y - .28 * i, start.z + .15 * Math.sin(i * 5.1) + .05 * i,
        ));
        path = new THREE.CatmullRomCurve3(points, false, "catmullrom", .03);
    }
    const segments = branch ? 21 : steps, sides = halo ? 9 : 6;
    const tube = new THREE.TubeGeometry(path, segments, (branch ? .023 : .046) * (halo ? 4.7 : 1), sides, false);
    const positions = tube.attributes.position;
    const center = new THREE.Vector3(), point = new THREE.Vector3();
    for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const taper = branch ? 1 - t * .98 : .56 + .42 * Math.sin(Math.PI * t);
        const width = taper * (1 + .17 * Math.sin(t * 39));
        path.getPointAt(t, center);
        for (let j = 0; j <= sides; j++) {
            const index = i * (sides + 1) + j;
            point.fromBufferAttribute(positions, index).lerp(center, 1 - width);
            positions.setXYZ(index, point.x, point.y, point.z);
        }
    }
    return tube;
}

/** A widening helix gives wind a continuous, rising silhouette. */
export function vortexRibbon() {
    const positions: number[] = [], uv: number[] = [], indices: number[] = [];
    for (let i = 0; i <= 96; i++) {
        const t = i / 96, angle = t * Math.PI * 5.5, radius = .35 + t * 1.9;
        const width = Math.sin(t * Math.PI) * .2;
        for (const edge of [-1, 1]) {
            positions.push(Math.cos(angle) * radius, t * 6.4 + edge * width, Math.sin(angle) * radius);
            uv.push(t, (edge + 1) / 2);
        }
        if (i < 96) { const n = i * 2; indices.push(n, n + 1, n + 2, n + 2, n + 1, n + 3); }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices); geometry.computeVertexNormals();
    return geometry;
}
