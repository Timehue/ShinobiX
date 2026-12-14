import { chronicleBoneWeight, type chronicleFrontRig } from "./chronicle-motion";
import { portraitVolume } from "./chronicle-relief";
import { isLeviathan } from "./chronicle-figure-art";

// Joint positions are in the native front painting. A joint turns around
// its pivot and fades across the seam with the surrounding cloth.
type Joint = [pivotX: number, pivotY: number, tipX: number, tipY: number, radius: number, degrees: number];
type Portrait = {
  size: [number, number]; head: Joint; arm: Joint; cloth: Joint;
  light: [number, number, number]; tint: number; beat: number;
};

export const mythicPortraits: Record<string, Portrait> = {
  "legacy-first-flame": {
    size: [159,310], head: [82,65,85,42,25,-5], arm: [53,77,25,48,23,9], cloth: [89,129,139,242,31,-6],
    light: [24,43,33], tint: 0xff9128, beat: .27,
  },
  "legacy-gate-opener": {
    size: [172,306], head: [96,58,98,30,23,5], arm: [42,79,49,144,18,-6], cloth: [53,133,13,231,25,7],
    light: [59,160,32], tint: 0x79d6ff, beat: .48,
  },
  "legacy-hundred-storms": {
    size: [169,296], head: [78,46,83,21,21,5], arm: [106,75,144,48,21,-12], cloth: [61,166,17,248,29,6],
    light: [144,39,34], tint: 0x919eff, beat: .32,
  },
  "legacy-duel-sovereign": {
    size: [166,301], head: [86,45,87,22,23,-5], arm: [44,59,80,67,21,-8], cloth: [54,125,13,210,24,7],
    light: [80,69,25], tint: 0xffdb81, beat: .38,
  },
  "legacy-silent-empire": {
    size: [173,304], head: [84,50,88,23,23,6], arm: [67,87,96,52,16,-7], cloth: [48,103,4,167,29,9],
    light: [96,52,17], tint: 0xba8fff, beat: .57,
  },
  "legacy-last-bastion": {
    size: [178,297], head: [93,48,96,24,26,-4], arm: [122,99,149,143,46,-4], cloth: [58,130,17,234,26,4],
    light: [152,127,47], tint: 0xffbd5c, beat: .24,
  },
  "legacy-founders-shadow": {
    size: [161,303], head: [74,53,78,28,23,6], arm: [39,65,57,80,17,-9], cloth: [120,95,151,215,26,-6],
    light: [88,68,23], tint: 0xffd879, beat: .46,
  },
  "legacy-world-awakener": {
    size: [175,331], head: [86,86,90,54,27,-6], arm: [31,123,26,32,18,-4], cloth: [107,140,164,264,26,-5],
    light: [29,51,42], tint: 0x66deff, beat: .32,
  },
  "legacy-horizons-end": {
    size: [159,311], head: [77,51,82,24,24,6], arm: [114,68,93,108,22,8], cloth: [118,103,146,210,26,-8],
    light: [82,99,39], tint: 0x84ffdb, beat: .53,
  },
  "legacy-deathless-ember": {
    size: [172,318], head: [90,65,89,37,25,-6], arm: [119,76,109,119,20,9], cloth: [120,142,161,242,27,-6],
    light: [109,118,25], tint: 0xff6a24, beat: .36,
  },
  "story-story-ai-stormveil-village-100": {
    size: [171,273], head: [80,56,78,25,27,-6], arm: [49,58,23,80,20,12], cloth: [105,101,150,203,30,-7],
    light: [25,69,36], tint: 0x92bcff, beat: .24,
  },
  "story-story-ai-ashen-leaf-village-100": {
    size: [182,307], head: [93,65,94,41,22,-5], arm: [52,90,60,130,18,11], cloth: [126,137,165,248,27,-6],
    light: [62,127,39], tint: 0xff8027, beat: .3,
  },
  "story-story-ai-frostfang-village-100": {
    size: [171,316], head: [81,65,74,34,28,-5], arm: [127,92,140,178,23,-6], cloth: [58,142,13,244,28,5],
    light: [72,44,33], tint: 0x79e8ff, beat: .46,
  },
  "story-story-ai-moonshadow-village-100": {
    size: [169,284], head: [80,55,89,30,21,5], arm: [121,91,119,47,19,8], cloth: [38,101,11,146,26,11],
    light: [120,51,28], tint: 0xce94ff, beat: .51,
  },
};

// The neck drives the head. The dorsal sail and distal tail lag behind it.
export const leviathan: Portrait = {
  size: [429,640], head: [244,111,86,211,96,7], arm: [322,124,408,218,58,-9],
  cloth: [149,414,344,601,72,-10], light: [111,178,23], tint: 0x38dbff, beat: .39,
};

const cols = 32, rows = 56;
function weight(joint: Joint, x: number, y: number) {
  const [ax, ay, bx, by, radius] = joint;
  const dx = bx - ax, dy = by - ay;
  const u = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  const distance = ((x - ax - dx * u) ** 2 + (y - ay - dy * u) ** 2) / (radius ** 2);
  return Math.exp(-.54 * distance) * Math.min(1, u * 2 + .2);
}

export function portraitVertices(rig: Portrait) {
  const vertices = new Float32Array((cols + 1) * (rows + 1) * 5);
  let slot = 0;
  for (let row = 0; row <= rows; row++) for (let col = 0; col <= cols; col++) {
    const u = col / cols, v = row / rows;
    const x = u * rig.size[0], y = v * rig.size[1];
    const head = weight(rig.head, x, y);
    const arm = weight(rig.arm, x, y) * (1 - head);
    vertices[slot++] = u;
    vertices[slot++] = v;
    vertices[slot++] = head;
    vertices[slot++] = arm;
    vertices[slot++] = weight(rig.cloth, x, y) * (1 - arm - head);
  }
  return vertices;
}

export function portraitPose(rig: Portrait, t: number) {
  const envelope = Math.sin(Math.PI * Math.min(1, Math.max(0, t)));
  const accent = Math.exp(-((t - rig.beat) ** 2) * 46);
  const rebound = Math.exp(-((t - rig.beat - .19) ** 2) * 61);
  if (rig === leviathan) {
    return {
      head: envelope * (.55 - 1.5 * accent + .65 * rebound),
      arm: envelope * Math.sin(8 * t - .6),
      cloth: envelope * Math.sin(8 * t - 2.1),
      energy: envelope * (.52 + .65 * accent),
    };
  }
  return {
    head: envelope * (.35 + .65 * accent),
    arm: envelope * (.4 + accent - .32 * rebound),
    cloth: envelope * (.5 + .44 * rebound),
    energy: envelope * (.52 + .48 * accent),
  };
}

type View = NonNullable<ReturnType<typeof chronicleFrontRig>>;
type ArrivalRig = {
  view: View; size: View["size"]; light: [number, number, number]; tint: number;
  swim: boolean; hover: boolean; beat: number;
};

export function arrivalRig(id: string, view: View, tint: number): ArrivalRig {
  const [x, y] = view.cast;
  const swim = isLeviathan(id);
  const hover = swim || view.bones.some(b => b.r === "wingL") &&
    !view.bones.some(b => b.r.startsWith("limb") && b.b[1] > .84 * view.size[1]);
  return {
    view, size: view.size, tint, swim, hover,
    light: [x, y, .105 * Math.min(...view.size)],
    beat: swim ? .39 : hover ? .33 : .31 + .18 * y / view.size[1],
  };
}

// Store the six joint influences once at texture upload. Never bend outside
// a painted joint's gate, or pull planted feet along with an arm.
export function arrivalVertices({ view }: ArrivalRig) {
  const vertices = new Float32Array((cols + 1) * (rows + 1) * 8);
  let k = 0;
  for (let row = 0; row <= rows; row++) for (let col = 0; col <= cols; col++) {
    const u = col / cols, v = row / rows;
    vertices[k++] = u;
    vertices[k++] = v;
    let total = 0;
    for (let i = 0; i < view.bones.length; i++) {
      const influence = chronicleBoneWeight(view.bones[i], u * view.size[0], v * view.size[1]);
      vertices[k + i] = influence;
      total += influence;
    }
    if (total > 1) for (let i = 0; i < view.bones.length; i++) vertices[k + i] /= total;
    k += 6;
  }
  return vertices;
}

export function poseArrival(rig: ArrivalRig, t: number, joints: Float32Array) {
  const { view, beat, swim } = rig;
  const e = Math.sin(Math.PI * Math.max(0, Math.min(1, t)));
  const push = Math.exp(-48 * (t - beat) ** 2);
  const settle = Math.exp(-57 * (t - beat - .2) ** 2);
  const breath = .48 + .56 * push - .12 * settle;
  for (const [i, bone] of view.bones.entries()) {
    const [x, y] = bone.p;
    const side = bone.b[0] < view.root[0] ? -1 : 1;
    const radius = Math.hypot(bone.b[0] - x, bone.b[1] - y);
    // Long, thin extremities must not shear away from their attachment.
    const turn = Math.min(.16, .8 * bone.s / Math.max(1, radius));
    const reach = radius / Math.max(...view.size);
    let angle: number;
    switch (bone.r) {
      case "wingL": case "wingR":
        angle = side * (.89 * Math.sin(t * 9 - 1.3 - reach - .071 * side) - .34 * settle);
        break;
      case "tail":
        angle = Math.sin(8 * t - 2.15 - 1.7 * bone.b[1] / view.size[1]);
        break;
      case "cape":
        angle = side * (.67 * Math.sin(t * 7.5 - 1.4) + .23 * Math.sin(t * 14 - reach * 3.4));
        break;
      case "head":
        // Outer heads follow the central call a fraction later.
        angle = side * (.22 - .7 * (i ? Math.exp(-48 * (t - beat - .06 * i) ** 2) : push) + .33 * settle);
        break;
      default: {
        const planted = y > view.size[1] * .56 && bone.b[1] > view.size[1] * .83;
        angle = planted ? 0 : -side * (.22 + .72 * push - .36 * settle);
      }
    }
    joints[3 * i] = x;
    joints[3 * i + 1] = y;
    joints[3 * i + 2] = angle * turn * e * (view.k ?? 1);
  }
  return e * (swim ? .52 + .65 * push : breath);
}

// The lens eases back before the creature's call. Its centre of mass
// settles first, with the shoulder and head carrying the remaining turn.
export function portraitCamera(t: number, beat: number, flying: boolean) {
  const u = Math.max(0, Math.min(1, t));
  const env = Math.sin(Math.PI * u);
  const before = Math.exp(-((u - beat + .19) ** 2) * 72);
  const advance = Math.exp(-((u - beat) ** 2) * 51);
  const settle = Math.exp(-((u - beat - .18) ** 2) * 63);
  const yaw = env * (.11 * Math.sin(5.4 * u - 1.48) - .037 * advance);
  const push = env * (.043 * advance - .022 * before - .014 * settle + .018 * u);
  const breath = env * (.47 * Math.sin(9.7 * u - 1.06) + .65 * advance - .39 * settle);
  const heave = env * (flying ? .012 * Math.sin(8 * u + .3) : .006 * (before + settle - advance));
  return { yaw, push, breath, heave };
}

const vertex = `
attribute vec2 uv, section;
attribute vec3 weights, extra;
uniform vec3 joints[6];
uniform vec2 root;
uniform vec2 nativeSize;
uniform vec4 box;
uniform vec3 head, arm, cloth;
uniform vec3 motion;
varying vec2 paint;
varying float energy;
varying float relief;
uniform vec4 camera;
vec4 projectBody(vec2 pos, float pin, float depth, float centre) {
  // Rotate a shallow, weighted body volume around the spine. Planted
  // feet stay on the contact plane and near joints take more perspective.
  float lift = pin * camera.z;
  float torso = 1.0 - smoothstep(.03,.44,abs(uv.y-.36));
  pos.x += (uv.x-centre)*torso*lift*.045;
  pos.y += pin*camera.w - torso*lift*.012;
  float yaw = camera.x*pin;
  float dx = pos.x-centre;
  // Joint order separates the calling head from the folded wing. The
  // silhouette contributes thickness inside each anatomical layer.
  float form = clamp(.46*depth + .49*section.x + .29*section.y, .01, 1.13);
  float z = .21*form - sin(yaw)*dx;
  pos.x = centre + cos(yaw)*dx + sin(yaw)*form*.22;
  pos.y += z*pin*(camera.y*.23-camera.z*.034);
  float w = max(.8,1.-pin*camera.y*(.45+form+z));
  vec2 pivot = vec2(centre,.67);
  pos = pivot + (pos-pivot)/w;
  relief = form;
  return vec4((box.xy + pos*box.zw)*w,0.0,w);
}
vec2 turn(vec2 p, vec3 joint) {
  vec2 d = p - joint.xy;
  float c = cos(joint.z), s = sin(joint.z);
  return mat2(c,s,-s,c)*d - d;
}
void main() {
  paint = uv;
  energy = motion.y;
  vec2 p = uv * nativeSize;
  if (motion.z < -.5) {
    vec2 bend = turn(p,joints[0])*weights.x + turn(p,joints[1])*weights.y +
                turn(p,joints[2])*weights.z + turn(p,joints[3])*extra.x +
                turn(p,joints[4])*extra.y + turn(p,joints[5])*extra.z;
    float airborne = step(1.5,-motion.z);
    float pin = mix(1.0-smoothstep(.68,.94,uv.y),1.0,airborne);
    float chest = exp(-24.0*(uv.y-.35)*(uv.y-.35));
    float wave = sin(uv.y*8.0-motion.x*7.0);
    float swim = step(2.5,-motion.z);
    float spine = swim*smoothstep(.15,.58,uv.y);
    vec2 flow = vec2(spine*wave*.048, spine*cos(uv.y*8.0-motion.x*7.0)*.014);
    flow.y -= .011 + chest*.009 + airborne*.022;
    flow.x += (uv.x-root.x)*chest*.04 + (root.x-.5)*.03;
    vec2 pos = uv + pin*(bend/nativeSize + flow*energy);
    pos += (uv-vec2(root.x,.32))*pin*energy*(.028 + .045*swim*weights.x);
    float depth = min(1.,.16+chest*.49+.49*weights.x+.19*(weights.y+extra.x));
    gl_Position = projectBody(pos,pin,depth,root.x);
    return;
  }
  float pin = 1.0-smoothstep(.79,.94,uv.y);
  float ripple = sin(uv.y*10.0-motion.x*9.0+uv.x*1.5);
  vec2 move = turn(p,head)*weights.x + turn(p,arm)*weights.y +
              turn(p,cloth)*weights.z*(1.0+.52*ripple);
  float chest = exp(-36.0*(uv.y-.33)*(uv.y-.33));
  move.y -= energy*(2.2+1.3*chest);
  move.x += energy*((uv.x-.5)*chest*4.0+1.5*ripple*weights.z);
  // Project the advancing arm slightly toward the viewer.
  float z = 1.0 - pin*energy*weights.y*.045;
  if (motion.z > .5) {
    // A travelling bend runs down the spine. The head comes forward
    // on a shorter beat, with the trailing fin still turning behind it.
    float spine = smoothstep(.12,.48,uv.y);
    float bend = sin(uv.y*8.0-motion.x*7.0);
    move.x += spine*energy*bend*21.0;
    move.y += spine*energy*cos(uv.y*8.0-motion.x*7.0)*10.0;
    pin = 1.0;
    float neck = 1.0-smoothstep(.33,.68,uv.y);
    float push = neck*energy;
    // Project the snout around the eye line while the tail follows
    // the full length of the travelling bend.
    move += (p-vec2(111.,178.))*push*.14*weights.x;
    move.y += (15.0+10.0*smoothstep(216.,268.,p.y))*push*weights.x;
    move.x -= 7.0*push*weights.x;
    z = 1.0-.024*push;
  }
  vec2 pos = .5+((p+move*pin)/nativeSize-.5)/z;
  float depth = min(1.,.12+.38*chest+.57*weights.x+.52*weights.y);
  gl_Position = projectBody(pos,pin,depth,.5);
}`;
const fragment = `
precision mediump float;
uniform sampler2D image, volume;
uniform vec3 light, tint;
uniform vec2 texel;
varying vec2 paint;
varying float energy;
varying float relief;
uniform vec4 keyLight;
float pigment(vec4 px) {
  return dot(px.rgb,vec3(.24,.64,.12)) * px.a;
}
void main() {
  vec4 rgba = texture2D(image,paint);
  if (rgba.a < .004) discard;
  vec2 d = (paint-light.xy)/texel/light.z;
  float glow = exp(-dot(d,d)*1.5);
  // Sample neighbouring paint to rake light across scales and folds.
  // Details remain locked to UVs while the rig turns through the key.
  vec2 dx = vec2(texel.x*1.6,0.);
  vec2 dy = vec2(0.,texel.y*1.6);
  vec4 l = texture2D(image, paint-dx);
  vec4 r = texture2D(image, paint+dx);
  vec4 u = texture2D(image, paint-dy);
  vec4 v = texture2D(image, paint+dy);
  // Wide normals from the silhouette, small ridges from the paint.
  // Bias the dark side toward the bounce from the elemental floor.
  vec3 surface = texture2D(volume,paint).rgb;
  vec2 slope = surface.rg*2.-1.;
  vec2 detail = vec2(pigment(l)-pigment(r),pigment(u)-pigment(v));
  vec3 normal = normalize(vec3(slope*.76 + detail*.61,sqrt(max(.16,1.-dot(slope,slope)))));
  vec3 source = normalize(vec3(keyLight.xy,.76));
  float facing = dot(normal,source);
  float edge = max(0.,rgba.a-min(u.a,min(l.a,r.a)));
  float band = exp(-11.0*pow(abs(paint.x+.24*paint.y-keyLight.z),2.));
  float expose = energy * (.32+.68*band);
  float highlight = pow(max(0.,dot(normal,normalize(source+vec3(0.,0.,1.)))),17.);
  float shadow = .16*(1.-relief)*(1.-band);
  vec3 lit = rgba.rgb * (1.+energy*(.32*(facing-.48)-shadow));
  vec3 key = mix(tint,vec3(1.),.31);
  float silver = (.065+.29*pigment(rgba))*highlight;
  lit += key*expose*(.4*edge+.23*max(0.,facing-.51)+silver);
  lit += tint*energy*glow*(.42 + .16*keyLight.w);
  lit += tint*energy*(.16*pow(paint.y,4.)+.074*max(0.,normal.y)*surface.b);
  gl_FragColor = vec4(min(lit,vec3(1.))*rgba.a,rgba.a);
}`;

// Share the cinema context. Only the active painting occupies a GPU texture.
export function preparePortrait(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  if (!program) return;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (!shader) { gl.deleteProgram(program); return; }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program); return; }
  const texture = gl.createTexture(), points = gl.createBuffer(), triangles = gl.createBuffer();
  const surface = gl.createTexture(), crossSections = gl.createBuffer();
  const dispose = () => {
    gl.deleteTexture(surface);
    gl.deleteBuffer(crossSections);
    gl.deleteBuffer(points);
    gl.deleteBuffer(triangles);
    gl.deleteTexture(texture);
    gl.deleteProgram(program);
  };
  if (!texture || !surface || !points || !triangles || !crossSections) { dispose(); return; }
  const indices = new Uint16Array(cols * rows * 6);
  let cursor = 0;
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const i = row * (cols + 1) + col, j = i + cols + 1;
    indices.set([i, i + 1, j, j, i + 1, j + 1], cursor);
    cursor += 6;
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triangles);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  const loc = (name: string) => gl.getUniformLocation(program, name);
  const size = loc("nativeSize"), light = loc("light"), tint = loc("tint"), texel = loc("texel");
  const head = loc("head"), arm = loc("arm"), cloth = loc("cloth"), motion = loc("motion"), box = loc("box");
  const uv = gl.getAttribLocation(program, "uv"), weights = gl.getAttribLocation(program, "weights");
  const joint = (location: WebGLUniformLocation | null, bone: Joint, amount: number) =>
    gl.uniform3f(location, bone[0], bone[1], amount * bone[5] * Math.PI / 180);
  const extra = gl.getAttribLocation(program, "extra");
  const camera = loc("camera"), keyLight = loc("keyLight");
  const root = loc("root"), bones = loc("joints[0]");
  const turns = new Float32Array(18);
  const section = gl.getAttribLocation(program, "section");
  const volume = loc("volume");
  const options = () => {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };
  let loaded = "";
  const prime = (img: HTMLImageElement, rig: Portrait | ArrivalRig) => {
    if (!img.complete || !img.naturalWidth || gl.isContextLost()) return false;
    const src = img.currentSrc || img.src;
    if (loaded && loaded === src) return true;
    const field = portraitVolume(img);
    const adaptive = "view" in rig;
    const mesh = adaptive ? arrivalVertices(rig) : portraitVertices(rig);
    const stride = adaptive ? 8 : 5;
    const layers = adaptive ? rig.view.bones.map(b =>
      b.r === "head" ? 1 : b.r.startsWith("wing") ? -.25 : b.r === "cape" || b.r === "tail" ? -.12 : .6
    ) : [1, .75, -.11];
    const forms = new Float32Array((cols + 1) * (rows + 1) * 2);
    for (let i = 0, j = 0; i < mesh.length; i += stride, j += 2) {
      const x = Math.round(mesh[i] * (field.w - 1));
      const y = Math.round(mesh[i + 1] * (field.h - 1));
      forms[j] = field.data[(x + y * field.w) * 4 + 2] / 255;
      for (let k = 0; k < layers.length; k++) forms[j + 1] += layers[k] * mesh[i + k + 2];
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, points);
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, crossSections);
    gl.bufferData(gl.ARRAY_BUFFER, forms, gl.STATIC_DRAW);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, surface);
    options();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, field.w, field.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, field.data);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    options();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    if (gl.getError() !== gl.NO_ERROR) return false;
    loaded = src;
    return true;
  };
  return {
    dispose, prime,
    // Some drivers defer native compilation until a draw. Run the actual
    // portrait shader on an empty texel before a creature is known. The
    // first real upload replaces both the texel and this triangle.
    warm() {
      if (loaded || gl.isContextLost()) return;
      gl.useProgram(program);
      gl.uniform2f(size, 1, 1);
      gl.uniform4f(box, -1, 1, 2, -2);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      options();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindBuffer(gl.ARRAY_BUFFER, points);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 2, 0, 0, 2]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(uv);
      gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disableVertexAttribArray(uv);
    },
    draw(img: HTMLImageElement, rig: Portrait | ArrivalRig, canvas: HTMLCanvasElement, t: number, mirrored: boolean) {
      if (!prime(img, rig)) return false;
      const image = img.getBoundingClientRect(), bounds = canvas.getBoundingClientRect();
      if (!image.width || !image.height || !bounds.width || !bounds.height) return false;
      const scale = Math.min(image.width / img.naturalWidth, image.height / img.naturalHeight);
      const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
      const x = image.left - bounds.left + (image.width - w) / 2;
      const y = image.top - bounds.top + (image.height - h) / 2;
      gl.useProgram(program);
      gl.uniform1i(volume, 1);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, surface);
      gl.activeTexture(gl.TEXTURE0);
      gl.enableVertexAttribArray(section);
      gl.bindBuffer(gl.ARRAY_BUFFER, crossSections);
      gl.vertexAttribPointer(section, 2, gl.FLOAT, false, 8, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, points);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triangles);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const adaptive = "view" in rig;
      gl.enableVertexAttribArray(uv);
      gl.enableVertexAttribArray(weights);
      const stride = adaptive ? 32 : 20;
      gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, stride, 0);
      gl.vertexAttribPointer(weights, 3, gl.FLOAT, false, stride, 8);
      if (adaptive) {
        gl.enableVertexAttribArray(extra);
        gl.vertexAttribPointer(extra, 3, gl.FLOAT, false, stride, 20);
      } else gl.disableVertexAttribArray(extra);
      gl.uniform4f(box, 2 * (x + (mirrored ? w : 0)) / bounds.width - 1, 1 - 2 * y / bounds.height,
        (mirrored ? -2 : 2) * w / bounds.width, -2 * h / bounds.height);
      const cameraPose = portraitCamera(t, rig.beat, adaptive ? rig.hover : rig === leviathan);
      gl.uniform4f(camera, cameraPose.yaw, cameraPose.push, cameraPose.breath, cameraPose.heave);
      const key = (t * 1.44 - .66) * Math.PI;
      gl.uniform4f(keyLight, Math.sin(key), -.73, 1.35 * t - .07, Math.cos(key));
      const [width, height] = rig.size;
      gl.uniform2f(size, width, height);
      gl.uniform2f(texel, 1 / width, 1 / height);
      gl.uniform3f(light, rig.light[0] / width, rig.light[1] / height, rig.light[2]);
      gl.uniform3f(tint, (rig.tint >> 16) / 255, ((rig.tint >> 8) & 255) / 255, (rig.tint & 255) / 255);
      if (adaptive) {
        const energy = poseArrival(rig, t, turns);
        gl.uniform3fv(bones, turns);
        gl.uniform2f(root, rig.view.root[0] / width, rig.view.root[1] / height);
        gl.uniform3f(motion, t, energy, rig.swim ? -3 : rig.hover ? -2 : -1);
      } else {
        const pose = portraitPose(rig, t);
        joint(head, rig.head, pose.head);
        joint(arm, rig.arm, pose.arm);
        joint(cloth, rig.cloth, pose.cloth);
        gl.uniform3f(motion, t, pose.energy, rig === leviathan ? 1 : 0);
      }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
      gl.disableVertexAttribArray(extra);
      gl.disableVertexAttribArray(section);
      return true;
    },
  };
}
