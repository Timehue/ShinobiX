import * as THREE from "three";

/** One pool for the basalt teeth of the upheaval and the blue ice of the
 * freezing wave. The rough foot is buried flush with the paving. Five planes
 * cross each piece, with an oblique break at the tip and no open cap. */
export function createSignatureCrystals(layers: number) {
    const base = new THREE.CylinderGeometry(.13, .49, 1, 5, 5);
    const geometry = base.toNonIndexed();
    base.dispose();
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i) + .5, z = p.getZ(i);
        const split = 1 + .15 * Math.sin(y * 12 + x * 3 + z) + (y > .74 && y < .9 ? .24 : 0);
        p.setXYZ(i, x * split + .13 * y * y, y * (1 + .24 * z - .19 * x), z * split);
    }
    geometry.computeVertexNormals();
    const uniforms = { ice: { value: 0 }, age: { value: 0 } };
    const material = new THREE.ShaderMaterial({
        uniforms, transparent: true, toneMapped: false,
        vertexShader: `varying vec3 pos,face;varying float id;
void main(){
 pos=position;id=float(gl_InstanceID);
 mat3 m=mat3(instanceMatrix);
 vec3 n=normal/vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
 face=normalize(normalMatrix*m*n);
 gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(pos,1.);
}`,
        fragmentShader: `varying vec3 pos,face;varying float id;uniform float ice,age;
void main(){
 float u=pos.x+pos.z*.6;
 float h=pos.y+u*.27;
 float stratum=sin(27.*h+2.3*sin(17.*u+id)+.65*sin(55.*u-id));
 float grain=.5+.5*sin(143.*h+stratum*1.4);
 float hot=1.-smoothstep(.03,.22,abs(stratum));
 float f=.5+.5*dot(normalize(face),vec3(-.49,.8,.34));
 float rim=pow(max(0.,1.-abs(face.z)),3.);
 vec3 base=mix(vec3(.048,.026,.021),vec3(.55,.30,.124),f*f*(.55+.3*grain+.16*stratum));
 vec3 stone=base+vec3(1.6,.57,.062)*(hot*.78+pow(max(0.,1.-pos.y),3.)+.43*rim)*(1.-age*.77);
 float gleam=pow(max(0.,cos(h*8.+u*3.+age*7.+id)),18.);
 vec3 frost=mix(vec3(.02,.20,.52),vec3(.19,.92,1.),f*pos.y)+vec3(.68,.95,1.16)*(rim+.44*gleam+hot*.48);
 gl_FragColor=vec4(mix(stone,frost,ice),mix(.98,.85,ice));
}`,
    });
    const pairs = 1 + layers;
    const mesh = new THREE.InstancedMesh(geometry, material, pairs * 6);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const pose = new THREE.Object3D();
    const rear = [0, 0, 0];
    let lastBeat = -1;
    function erupt(at: number, age: number, ice: boolean, targets: readonly (readonly number[])[], eye: THREE.Vector3) {
        mesh.visible = age > 0 && age < 1 && targets.length > 0;
        if (!mesh.visible) return;
        uniforms.ice.value = ice ? 1 : 0;
        uniforms.age.value = age;
        let count = 0;
        for (let i = 0; i < Math.min(3, targets.length); i++) {
            const mark = targets[i];
            // Leave a gap in front of the target. Latch the formation on
            // contact rather than orbiting the stones as the lens moves.
            if (lastBeat !== at) rear[i] = Math.atan2(mark[2] - eye.z, mark[0] - eye.x);
            for (let j = 0; j < 2 * pairs; j++) {
                const n = Math.floor(j / 2) / (pairs - 1);
                const angle = rear[i] + (j % 2 ? -1 : 1) * (.63 + n * 1.22);
                const reach = 1.15 + .51 * n;
                const phase = age - .08 * n;
                const rise = THREE.MathUtils.smoothstep(phase, 0, .16) * (1 - THREE.MathUtils.smoothstep(age, .58 + .1 * n, 1));
                const high = (1.65 + 1.73 * (1 - n) + .28 * Math.sin(j * 13 + i)) * rise;
                const width = (ice ? .71 : 1.16) * Math.sqrt(rise) * (1 - n * .34);
                pose.position.set(mark[0] + Math.cos(angle) * reach, -.105, mark[2] + Math.sin(angle) * reach);
                pose.rotation.set(.22 + n * .43, Math.PI * .5 - angle, 0, "YXZ");
                pose.rotateY(j * 1.94 + i);
                pose.scale.set(Math.max(.001, width), Math.max(.001, high), Math.max(.001, width));
                pose.updateMatrix();
                mesh.setMatrixAt(count++, pose.matrix);
            }
        }
        lastBeat = at;
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
    }
    return { mesh, erupt };
}
