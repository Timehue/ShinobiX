import * as THREE from "three";

// One shared plate with six elemental coat paintings, six inlays, six magic
// effects and dry grain. Coordinates are fixed on the skin before posing.
export const PET_PIGMENT = "/pet-pigment-v1.webp?v=d8917d2e54de";
let pigment: THREE.Texture | undefined;
export function petPigment() {
    if (!pigment) {
        pigment = new THREE.TextureLoader().load(PET_PIGMENT);
        pigment.wrapS = pigment.wrapT = THREE.RepeatWrapping;
    }
    return pigment;
}

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

// Bake a small relief field once per shared geometry. A crease between two
// triangles holds ink. Convex ridges catch a fine ochre edge. Weight by the
// angle between the edge and the authored normal, independent of mesh scale.
export function preparePetRelief(geometry: THREE.BufferGeometry) {
    const { position, normal } = geometry.attributes;
    if (geometry.hasAttribute("petRelief") || !position || !normal) return;
    const sum = new Float32Array(position.count);
    const count = new Uint16Array(position.count);
    const index = geometry.index;
    function edge(a: number, b: number) {
        const x = position.getX(b) - position.getX(a);
        const y = position.getY(b) - position.getY(a);
        const z = position.getZ(b) - position.getZ(a);
        const length = Math.sqrt(x * x + y * y + z * z);
        if (length < 1e-8) return;
        const bend = ((normal.getX(b) - normal.getX(a)) * x
            + (normal.getY(b) - normal.getY(a)) * y
            + (normal.getZ(b) - normal.getZ(a)) * z) / length;
        sum[a] += bend;
        sum[b] += bend;
        count[a]++;
        count[b]++;
    }
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
        const a = index?.getX(i) ?? i, b = index?.getX(i + 1) ?? i + 1, c = index?.getX(i + 2) ?? i + 2;
        edge(a, b);
        edge(b, c);
        edge(c, a);
    }
    for (let i = 0; i < sum.length; i++) sum[i] = THREE.MathUtils.clamp(sum[i] / (count[i] || 1), -1, 1);
    geometry.setAttribute("petRelief", new THREE.BufferAttribute(sum, 1));
}

// A warm high key, violet bounce, textured half-tones and dark silhouette.
// The same fragment pass runs for field exports, the Yard, Rally and battle.
// Keep the shader in linear light, including the original UV colour atlas.
export function paintPetSurface(shader: Shader, brush: THREE.Texture, contour = 1) {
    shader.uniforms.uPetPigment = { value: brush };
    shader.uniforms.uPetContour = { value: contour };
    shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>
            attribute float petRelief;
            attribute vec4 _affinity;
            varying vec4 vPetAffinity;
            varying vec4 vPetBrush;
            varying vec3 vPetViewNormal;`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>
            vPetBrush = vec4(uv, petRelief, 0.);
            vPetAffinity = _affinity;
            vPetViewNormal = normalize(normalMatrix * normal);`)
        .replace("#include <defaultnormal_vertex>", `#include <defaultnormal_vertex>
            vPetViewNormal = normalize(transformedNormal);`);
    // For skinned MeshBasicMaterial the normal chunk precedes begin_vertex.
    shader.vertexShader = shader.vertexShader.replace("vPetViewNormal = normalize(normalMatrix * normal);",
        "#ifndef USE_SKINNING\nvPetViewNormal = normalize(normalMatrix * normal);\n#endif");
    shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
            uniform sampler2D uPetPigment;
            uniform float uPetContour;
            varying vec4 vPetAffinity;
            varying vec4 vPetBrush;
            varying vec3 vPetViewNormal;`)
        .replace("#include <opaque_fragment>", `
            vec3 pn = normalize(vPetViewNormal);
            if (!gl_FrontFacing) pn = -pn;
            vec3 pigment = max(vec3(0.),diffuseColor.rgb);
            // The two top rows hold fur and keratin, the next two half
            // rows hold calligraphic inlays. Inset each island for mips.
            float code = floor(vPetAffinity.w * 255. + .5) - 1.;
            float tile = mod(max(0.,code),6.);
            vec2 cell = vec2(mod(tile,3.),floor(tile / 3.));
            vec2 address = (cell + clamp(vPetAffinity.xy,.022,.978)) / vec2(3.,4.);
            float inlay = step(6.,code) - step(12.,code) + step(18.,code);
            address.y = 1. - mix(address.y,.5 + .5 * address.y,inlay);
            if (code >= 18.) {
                vec2 flare = cell + clamp(vPetAffinity.xy,.02,.98);
                address = vec2((1.5 + flare.x) / 4.5, .25 - flare.y * .125);
            }
            vec3 glaze = texture2D(uPetPigment,address).rgb;
            glaze = pow(glaze,vec3(2.2));
            float strength = vPetAffinity.z;
            float fire = max(max(glaze.r,glaze.g),glaze.b);
            vec3 luminous = strength * glaze * mix(.14 + .49 * fire,1.21,inlay);
            pigment = mix(pigment,glaze,strength * mix(.89,.43 * fire,inlay));
            float lum = dot(pigment,vec3(.2126,.7152,.0722));
            pigment = max(vec3(.0),mix(vec3(lum),pigment,1.17));
            // Mirror the dry brush inside its swatch. A hard wrap changes
            // the texture derivative across a face, picking a coarse mip
            // and leaving a dark line across the cheek on a close turn.
            vec2 strand = abs(mod(vPetBrush.xy * 2.8 + 1., 2.) - 1.);
            vec2 grain = (.038 + .924 * strand) / vec2(3.,4.);
            float brush = texture2D(uPetPigment,grain).r;
            float bristle = clamp((brush - .50) * 2.6,-.6,.6);
            float fold = smoothstep(.04,.62,-vPetBrush.z);
            float ridge = smoothstep(.12,.8,vPetBrush.z);
            float key = dot(pn,normalize(vec3(-.61,.74,.48))) + bristle * .19;
            float light = .62 * smoothstep(-.28,.66,key) + .38 * smoothstep(.03,.17,key);
            float shine = smoothstep(.64,.99,key);
            float grazing = 1. - abs(pn.z);
            float ink = smoothstep(.49,.85,grazing) * uPetContour;
            vec3 shadow = vec3(.31,.30,.48);
            vec3 sun = vec3(1.33,1.14,.99);
            vec3 gold = vec3(1.,.66,.34);
            vec3 paint = pigment * mix(shadow,sun,light);
            paint += (.023 + .20 * lum) * gold * (shine + .35 * ridge) * light;
            float rim = smoothstep(.23,.67,grazing) * (.036 + .28 * lum);
            paint += rim * mix(vec3(.34,.53,1.),gold,light);
            paint += luminous * (.82 + .18 * light);
            paint *= (1. + bristle * .27) * (1. - fold * .54);
            paint *= 1. - min(.94,ink * .89);
            vec3 reflected = min(max(outgoingLight,vec3(0.)),pigment * 1.8 + .08);
            outgoingLight = mix(paint,reflected,.078) + vec3(.002,.001,.004);
            if (code >= 18.) {
                float edge = min(min(vPetAffinity.x,1.-vPetAffinity.x),min(vPetAffinity.y,1.-vPetAffinity.y));
                if (fire * smoothstep(.004,.057,edge) < .085) discard;
                outgoingLight = glaze * (.92 + strength * .67);
            } else if (code >= 12.) {
                vec3 hue = tile < .5 ? vec3(1.,.032,.001)
                    : tile < 1.5 ? vec3(.012,.48,1.)
                    : tile < 2.5 ? vec3(.09,1.,.52)
                    : tile < 3.5 ? vec3(1.,.5,.012)
                    : tile < 4.5 ? vec3(.86,.36,.013) : vec3(.56,.14,1.);
                float core = strength * strength * strength;
                vec3 spark = hue * (strength * .94 + .035) + glaze * (.36 + .54 * strength);
                outgoingLight = spark + core * mix(hue,vec3(1.),tile == 0. ? .31 : .78);
            }
            #include <opaque_fragment>`);
}

export function paintPetMesh(mesh: THREE.Mesh, brush: THREE.Texture, contour = 1) {
    preparePetRelief(mesh.geometry);
    if (!mesh.geometry.hasAttribute("_affinity")) {
        // Older cached meshes have no second paint pass.
        const blank = new Uint8Array(mesh.geometry.attributes.position.count * 4);
        mesh.geometry.setAttribute("_affinity", new THREE.BufferAttribute(blank, 4, true));
    }
    for (const material of [mesh.material].flat()) {
        const setup = material.onBeforeCompile;
        const key = material.customProgramCacheKey();
        material.onBeforeCompile = function (shader, renderer) {
            setup.call(this, shader, renderer);
            paintPetSurface(shader, brush, contour);
        };
        material.customProgramCacheKey = () => key + "-paint-elemental-v3";
        material.needsUpdate = true;
    }
}
