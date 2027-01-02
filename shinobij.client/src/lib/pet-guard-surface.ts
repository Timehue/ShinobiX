import { Color, Vector2 } from "three";

// Use the actor's local surface for the travelling wave and view-space
// normals for the rim. Stretching the shield to fit a wing or a tail
// shouldn't change the apparent thickness of the light at its edge.
export const guardVertex = /* glsl */ `
    varying vec3 arm, eye, n;
    void main() {
        arm = normal;
        n = normalMatrix * normal;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        eye = -p.xyz;
        gl_Position = projectionMatrix * p;
    }
`;
export const guardFragment = /* glsl */ `
    varying vec3 arm, eye, n;
    uniform vec3 ink;
    uniform vec2 source, clock;
    void main() {
        vec3 p = normalize(arm);
        vec3 v = normalize(n);
        float d = clamp(dot(v, normalize(eye)), 0., 1.);
        float edge = 1. - smoothstep(.02, .52, d);
        float band = .5 + .5 * sin(5. * p.y + 2. * p.z + clock.x);
        float shine = max(0., dot(v, vec3(-.48,.83,.27)));
        float aa = fwidth(d) * .52;
        float line = 1. - smoothstep(.014, .045 + aa, abs(d - .21 - .04 * band));
        float thread = 1. - smoothstep(.006, .021 + aa, abs(d - .34 - .13 * band));
        float flare = line * (.68 + .32 * band) + .62 * thread * band * band;
        float hit = 0.;
        if (clock.y < 1.) {
            float a = length(p - vec3(source.x, 0., source.y)) - 1.98 * clock.y;
            hit = (1. - clock.y * clock.y) * (1. - smoothstep(.03, .16, abs(a)));
        }
        float bright = .78 * flare + .43 * pow(shine, 32.) + .67 * hit;
        vec3 color = mix(ink, vec3(.92, .98, 1.), min(1., bright));
        float glow = .53 * edge + .27 * (1. - d) * (1. - d);
        gl_FragColor = vec4(color, min(.95, .022 + glow * (.57 + .43 * band) + .84 * bright));
        #include <colorspace_fragment>
    }
`;

export function createGuardSurface(color: string) {
    // The renderer shallow-copies uniform descriptors on mount. Keep the
    // vectors themselves stable so the next frame reaches the GPU.
    const source = new Vector2(0, 1), clock = new Vector2(0, 1);
    let last = 0;
    return {
        uniforms: { ink: { value: new Color(color) }, source: { value: source }, clock: { value: clock } },
        // Never aim the same ripple again when the fighter turns back to
        // the next opponent. A missed or absorbed strike has no hit clock.
        update(now: number, hit: number, x: number, z: number, reduced: boolean) {
            if (last !== hit) {
                last = hit;
                if (x || z) source.set(x, z).normalize();
                else source.set(0, 1);
            }
            clock.x = reduced ? 0 : (now * .0017) % (2 * Math.PI);
            clock.y = reduced || !last ? 1 : Math.min(1, Math.max(0, (now - last) / 460));
        },
    };
}
