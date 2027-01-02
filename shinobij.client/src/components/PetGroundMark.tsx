import { useMemo } from "react";
import { Color, Vector4 } from "three";
import { WARFRONT_MAX_FEET } from "../lib/pet-warfront-footing";

const vertexShader = /* glsl */ `
    varying vec2 offset;
    void main() {
        offset = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }
`;

// Keep up to eight sole shadows and the larger penumbra in one draw.
// Coordinates follow the turning fighter. Distances use arena units so
// a round pad stays round on the long shadow of a four-legged animal.
const contactShader = /* glsl */ `
    varying vec2 offset;
    uniform vec3 ink;
    uniform float strength;
    uniform float aspect;
    uniform vec4 pads[${WARFRONT_MAX_FEET}];
    void main() {
        float alpha = 1. - smoothstep(.16, 1.12, length(offset));
        for (int i = 0; i < ${WARFRONT_MAX_FEET}; ++i) {
            vec4 pad = pads[i];
            if (pad.w <= 0.) break;
            vec2 d = (offset - pad.xy) * vec2(aspect, 1.) / pad.z;
            float contact = 1. - smoothstep(.02, 1., dot(d, d));
            alpha = max(alpha, 1.32 * contact * pad.w);
        }
        gl_FragColor = vec4(ink, min(.92, strength * alpha));
        #include <colorspace_fragment>
    }
`;

// Fixed screen-space smoothing keeps the far edge of a seal visible on phones.
const fragmentShader = /* glsl */ `
    varying vec2 offset;
    uniform vec3 ink;
    uniform float strength;
    uniform float seal;
    void main() {
        float r = length(offset);
        float aa = max(.005, fwidth(r) * .62);
        float alpha = 1. - smoothstep(.14, 1., r);
        if (seal > 0.) {
            float d = abs(r - .82);
            float rim = 1. - smoothstep(.016 - aa, .016 + aa, d);
            float wash = 1. - smoothstep(.0, .17, d);
            alpha = .74 * rim + .2 * wash;
            if (seal > 1.) {
                float inner = 1. - smoothstep(.007 - aa, .007 + aa, abs(r - .745));
                vec2 axes = abs(offset);
                float point = abs(max(axes.x, axes.y) - .82) + .65 * min(axes.x, axes.y);
                float glint = 1. - smoothstep(.09 - aa, .09 + aa, point);
                alpha = max(glint, alpha + .42 * inner);
            }
        }
        gl_FragColor = vec4(ink, strength * alpha);
        #include <colorspace_fragment>
    }
`;

/** Each mark replaces a single hard disc or ring, with no texture requests. */
export function PetGroundMark({ color, opacity, kind }: {
    color: string; opacity: number; kind: "shadow" | "team" | "selected";
}) {
    const uniforms = useMemo(() => ({
        ink: { value: new Color(color) }, strength: { value: opacity },
        ...(kind === "shadow" ? {
            aspect: { value: 1 },
            pads: { value: Array.from({ length: WARFRONT_MAX_FEET }, () => new Vector4(0, 0, 1, 0)) },
        } : { seal: { value: kind === "team" ? 1 : 2 } }),
    }), [color, opacity, kind]);
    const size = kind === "shadow" ? 3.4 : 2.4;
    return <>
        <planeGeometry args={[size, size]} />
        <shaderMaterial vertexShader={vertexShader} fragmentShader={kind === "shadow" ? contactShader : fragmentShader}
            uniforms={uniforms} transparent depthWrite={false} toneMapped={false} />
    </>;
}
