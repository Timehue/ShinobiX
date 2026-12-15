// A single streaming batch for the table. Dimensions and coordinates are CSS
// pixels, independent of the drawing buffer's resolution.
export type Shape = "mist" | "spark" | "shard" | "star" | "ring" | "leaf" | "tag" | "plate" | "vapor" | "stone" | "petal" | "flame" | "stroke" | "surf" | "pool" | "rift" | "curl" | "paper" | "glass" | "jet";
const shapes: Record<Shape, number> = { mist: 0, spark: 1, shard: 2, star: 3, ring: 4, leaf: 5, tag: 6, plate: 7, vapor: 8, stone: 9, petal: 10, flame: 11, stroke: 12, surf: 13,
  pool: 14, rift: 15, curl: 16, paper: 17, glass: 18, jet: 19 };
const limit = 1200;
const stride = 9;
const vertex = `
attribute vec2 position;
attribute vec3 brush;
attribute vec4 color;
uniform vec2 bounds;
varying vec3 stroke;
varying vec4 ink;
void main() {
  gl_Position = vec4((position/bounds*2.0-1.0)*vec2(1.0,-1.0),0.0,1.0);
  stroke = brush;
  ink = color;
}`;
const fragment = `
precision mediump float;
varying vec3 stroke;
varying vec4 ink;
float waveHash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+19.19);
  return fract((q.x+q.y)*q.z);
}
float sea(vec2 p){
  vec2 i=floor(p),f=fract(p);
  vec2 t=f*f*(3.-2.*f);
  return mix(mix(waveHash(i),waveHash(i+vec2(1.,0.)),t.x),
             mix(waveHash(i+vec2(0.,1.)),waveHash(i+1.),t.x),t.y);
}
void main() {
  vec2 p = stroke.xy;
  vec2 a = abs(p);
  float r = length(p);
  float f;
  if (stroke.z < 0.5) {
    f = pow(max(0.0, 1.0-r*r), 3.0);
  } else if (stroke.z < 1.5) {
    f = (1.0-smoothstep(0.0,1.0,a.y))*(1.0-smoothstep(0.74,1.0,a.x));
  } else if (stroke.z < 2.5) {
    f = 1.0-smoothstep(0.88,1.0,a.x+a.y*1.4);
    f *= p.y < 0.0 ? 1.0 : 0.48;
  } else if (stroke.z < 3.5) {
    f = max(0.0,1.0-r)*exp(-38.0*a.x*a.y);
  } else if (stroke.z < 4.5) {
    float d = abs(r-0.91);
    f = 1.0-smoothstep(0.0,0.034,d) + 0.18*(1.0-smoothstep(0.0,0.09,d));
  } else if (stroke.z < 5.5) {
    float v = p.y + 0.42*p.x*p.x;
    f = (1.0-smoothstep(0.84,1.0,abs(v)+p.x*p.x))*(v > 0.0 ? 0.6 : 1.0);
  } else if (stroke.z < 6.5) {
    // Rolled paper with inset ink bars and a stamped seal.
    float rim = max(a.x, a.y);
    float bar = step(a.x, .51)*step(.09, p.y)*step(a.y,.65)*step(.36,fract(p.y*6.));
    float stamp = length(vec2(p.x,(p.y+.4)*1.6));
    f = (.83-.62*bar-.45*step(stamp,.4)-.34*step(.69,rim))*(1.-smoothstep(.91,1.,rim));
    f += .4*step(.78,rim)*step(rim,.93);
  } else if (stroke.z < 7.5) {
    float d = max(a.x, a.y + max(0.,a.x-.19)*.68);
    f = (1.-smoothstep(.93,1.,d))*(.13+.62*smoothstep(.76,.95,d)+.14*step(p.x,0.));
  } else if (stroke.z < 8.5) {
    vec2 v = p*2.8+stroke.z*11.;
    float billow = sea(v)*.55+sea(v*2.34)*.27+sea(v*6.6)*.18;
    float cloud = (1.-smoothstep(.27,.99,r+.67*(billow-.42)))*ink.a;
    vec3 color = mix(ink.rgb*.24,ink.rgb*1.2,billow*(.72-.33*p.y));
    gl_FragColor = vec4(color,1.)*cloud;
    return;
  } else if (stroke.z < 9.5) {
    float seed = (stroke.z-9.)*2.;
    vec2 uv = vec2(p.x*3.+seed*17.,p.y*4.3);
    float layers = sea(uv*.7)+.56*sea(uv*2.1)+.24*sea(uv*6.9);
    // Eroded strata, chipped edges and a steep sunlit face.
    float cap = p.y+.43-.22*abs(p.x)+(.55-seed)*p.x*.62;
    float plane = abs(p.x+.18*p.y-.2+seed*.26)+.13*abs(p.y);
    float d = max(max(plane,a.y+.38*a.x),.78*(a.x+a.y))+.19*(layers-.85);
    float ridge = sin(17.*p.y+1.72*layers+seed*p.x*7.);
    float edge = abs(cap+.26*(layers-.83));
    float top = 1.-smoothstep(-.09,.01,cap+.26*(layers-.83));
    float wall = .14+.26*step(.28, p.x+.27*layers-.19*p.y)+.18*layers+.07*ridge;
    float light = mix(wall,.69+.21*layers,top)+.35*(1.-smoothstep(.0,.07,edge));
    float mask = (1.-smoothstep(.86,.95,d))*(1.-smoothstep(.38,1.,p.y))*ink.a;
    gl_FragColor = vec4(ink.rgb*light,1.)*mask;
    return;
  } else if (stroke.z < 10.5) {
    float d = length(vec2(p.x,p.y*(1.18+.62*p.x)));
    f = (1.-smoothstep(.8,.99,d))*(.53+.4*step(.04,p.y))*(1.-step(.91,a.y));
  } else if (stroke.z < 11.5) {
    float d = length(vec2((p.x+.18*sin(p.y*4.5))*(1.5-p.y),p.y));
    f = (1.-smoothstep(.36,1.,d))*(.73+.23*p.y);
  } else if (stroke.z < 12.5) {
    float width = (1.0-p.x*.82)*.51;
    float fibre = .72+.28*cos(p.y*51.+2.6*p.x);
    f = (1.-smoothstep(width*.52,width,a.y))*(1.-smoothstep(.75,1.,a.x))*fibre;
  } else if (stroke.z < 13.75) {
    // A translucent breaking wave travels across the playing surface.
    float t = (stroke.z-13.)*2.;
    vec2 q = .5+.5*p;
    float phase = q.x*13. - 8.*t;
    float front = .89-.79*t+.052*sin(phase)+.029*sin(phase*2.6)+.08*sin(3.14159*q.x);
    float depth = q.y-front;
    if (depth < -.19 || depth > .74) discard;
    vec2 uv = vec2(q.x*20.,(q.y+.61*t)*9.);
    float swell = sea(uv+vec2(-1.4*t,t));
    vec2 curl = vec2(swell, sea(uv*1.44+vec2(4.2*t,0.)));
    vec2 v = uv*2.9+curl*2.61;
    float froth = sea(v-t*1.3);
    float grain = sea(v*3.2+froth*2.6);
    float roll = depth + .138*(swell-.5)+.096*(froth-.5)+.033*(grain-.5);
    // The rim has a bright leading lip and receding islands of foam.
    float rim = 1.-smoothstep(.005,.057,abs(roll));
    float wet = smoothstep(-.02,.03,roll)*(1.-smoothstep(.03,.52,roll));
    float foam = smoothstep(.27,.63,grain*.36+froth*.64-.94*abs(roll))*
      (1.-smoothstep(.05,.25,abs(roll)));
    float caustic = 1.-smoothstep(.025,.17,abs(sin(v.x+froth*4.)*.67+cos(v.y+grain*1.9)));
    float fade = (1.-smoothstep(.81,1.,a.x))*(1.-smoothstep(.83,1.,a.y));
    vec3 water = ink.rgb*wet*(.59+.51*caustic+.3*grain)+vec3(.54,.91,1.)*(rim*.66+foam*.77);
    gl_FragColor = vec4(water,min(1.,wet+rim+foam))*fade*ink.a;
    return;
  } else if (stroke.z < 14.75) {
    // Reflection under a passing wave. The near rim is brighter than
    // the far edge and the lattice flows through the ellipse.
    float t = (stroke.z-14.)*2.;
    float lip = r-.91+.04*sin(11.*p.x+4.*t)+.02*sin(p.y*15.+p.x*23.);
    if (lip>.07) discard;
    vec2 q = vec2(p.x*6.-2.2*t,p.y*3.+t*5.);
    q += vec2(sin(q.y*1.56+t*8.),sin(q.x+t*5.))*.81;
    float ridge = abs(cos(q.x+q.y)+.72*sin(q.y*2.44)+.64*sin(q.x*1.74));
    float glint = 1.-smoothstep(.024,.18,ridge);
    float foam = (1.-smoothstep(.006,.104,abs(lip)))*(.59+.39*p.y);
    vec3 pool = mix(ink.rgb*.55,vec3(.8,.98,1.),foam);
    float cover = (1.-smoothstep(-.19,.06,lip))*(.21+glint*.44);
    gl_FragColor = vec4(pool,1.)*min(cover+foam,1.)*ink.a;
    return;
  } else if (stroke.z < 15.75) {
    // Travelling fracture, two shelves separated by an open seam.
    float t = (stroke.z-15.)*2.;
    float n = sea(vec2(11.*p.x,2.1)) + .42*sea(vec2(26.*p.x,1.3));
    float seam = p.y+.72*(n-.69)+.19*sin(6.5*p.x);
    float width = max(.0,1.-a.x*a.x)*(.08+.22*n);
    float gap = abs(seam)-width;
    float lip = 1.-smoothstep(.012,.138,abs(gap));
    float dark = (1.-smoothstep(.0,.43,gap))*.84;
    float heat = (.64+.36*sin(p.x*9.-t*6.))*(1.-smoothstep(.012,.12,abs(seam)));
    float front = (1.-smoothstep(t*2.-1.,t*2.-.78,p.x))*(1.-smoothstep(.68,1.,a.x));
    float cover = max(dark,lip);
    vec3 cut = vec3(.041,.02,.039)*dark + ink.rgb*(lip*(.69-.22*sign(seam))+heat);
    gl_FragColor = vec4(cut,min(1.,cover+heat))*front*ink.a;
    return;
  } else if (stroke.z < 16.75) {
    // Tapered bristles of a long curved brush stroke.
    float t = (stroke.z-16.)*2.;
    float bend = p.y + .57*p.x*p.x - .19 + .082*sin(5.*p.x-5.*t);
    float grain = .61+.28*sin(57.*bend+4.*p.x+4.*t)+.11*cos(103.*bend-6.*t);
    float width = max(.01,(1.-p.x*p.x)*(.64-.17*p.x));
    float low = abs(bend+.1)/width;
    float body = (1.-smoothstep(.36,1.,low))*(.33+.56*grain);
    float filament = (1.-smoothstep(.025,.114,abs(bend+.34*width)))*(1.-a.x);
    f = (body+filament)*(1.-smoothstep(.78,1.,a.x));
  } else if (stroke.z < 17.75) {
    // Deckled paper, curled ends, fine writing and a vermilion seal.
    float t = (stroke.z-17.)*2.;
    float grain = waveHash(floor(p*vec2(48.,128.)));
    vec2 q = vec2(p.x+.055*sin(p.y*4.-t*4.),p.y+.043*p.x*p.x);
    vec2 d = abs(q);
    float cut = max(d.x,d.y)+.045*grain;
    float roll = smoothstep(.72,.84,d.y);
    float light = (.91+.065*grain+.077*cos(5.*q.x+t*3.))*(1.-.26*smoothstep(.72,.98,d.x));
    vec3 paper = mix(vec3(.99,.83,.56),mix(vec3(1.,.94,.8),ink.rgb,.28),.74)*light;
    float border = step(.69,d.x)*step(d.x,.76)+step(.66,d.y)*step(d.y,.705)*step(d.x,.73);
    float row = floor(8.*q.y);
    float write = step(.38,fract(8.*q.y+.18*q.x))*step(d.x,.23+.25*waveHash(vec2(row,2.)));
    write *= step(-.14,q.y)*step(q.y,.56);
    float stamp = max(d.x,abs((q.y+.38)*1.92));
    float mark = max(step(.21,stamp)*step(stamp,.369),step(stamp,.15));
    paper = mix(paper,vec3(.19,.083,.033),clamp(.69*border+.98*write,0.,1.));
    paper = mix(paper,vec3(.79,.07,.025),mark);
    paper = mix(paper,vec3(.97,.64,.27)*(.62+.42*cos((d.y-.84)*33.)),roll);
    gl_FragColor = vec4(paper,1.)*(1.-smoothstep(.91,.99,cut))*ink.a;
    return;
  } else if (stroke.z < 18.75) {
    // A bevel, a dark reflected horizon and a travelling silver glint.
    float t = (stroke.z-18.)*2.;
    float facet = max(max(a.x,a.y),.686*(a.x+a.y));
    float bevel = smoothstep(.73,.84,facet);
    float line = abs(p.x+.54*p.y+1.59-3.36*t);
    float glint = (1.-smoothstep(.03,.26,line))+.53*(1.-smoothstep(.018,.056,abs(line-.39)));
    float sky = smoothstep(-.15,.13,-p.y+.22*p.x);
    vec3 surface = mix(vec3(.07,.09,.19),ink.rgb,.2+.44*sky+.11*sin(8.*p.y+5.*p.x));
    surface = mix(surface,ink.rgb*(.8-.33*p.y+.17*p.x),bevel);
    surface += vec3(.9,.97,1.)*(.65*glint+.71*(1.-smoothstep(.005,.044,abs(facet-.78))));
    gl_FragColor = vec4(surface,1.)*ink.a*(1.-smoothstep(.89,.97,facet));
    return;
  } else {
    // Flame roots stay fixed while the tongues shear upward.
    float t = (stroke.z-19.)*2.;
    vec2 q = p*vec2(3.4,2.7)+vec2(0.,6.*t);
    float n = sea(q)+.47*sea(2.17*q+vec2(.0,t*4.));
    float v = 1.-smoothstep(.14,1.,p.y);
    float x = abs(p.x + (n-.69)*.43*v + .15*v*sin(3.*p.y+8.*t));
    float d = x*(1.33-.83*p.y)+.59*a.y+.46*max(-p.y,0.)+.3*(n-.73);
    float core = 1.-smoothstep(.03,.61,d);
    float shade = smoothstep(.48,.89,d);
    vec3 fire = mix(ink.rgb,vec3(1.,.88,.38),core);
    fire = mix(fire,vec3(.84,.08,.016),shade);
    gl_FragColor = vec4(fire,1.)*ink.a*(1.-smoothstep(.47,.82,d))*(1.-smoothstep(.64,.99,p.y));
    return;
  }
  gl_FragColor = vec4(ink.rgb,1.0)*min(1.0,ink.a*f);
}`;

export class ChronicleBrush {
  readonly data = new Float32Array(limit * 4 * stride);
  count = 0;
  opacity = 1;
  density = 1;

  mark(shape: Shape, x: number, y: number, rx: number, ry: number, angle: number, rgb: number, alpha: number, phase = 0) {
    alpha *= this.opacity;
    if (alpha < .008 || rx <= 0 || ry <= 0 || this.count >= limit) return;
    const c = Math.cos(angle), s = Math.sin(angle);
    const data = this.data;
    let at = this.count++ * 4 * stride;
    for (let i = 0; i < 4; i++) {
      const u = i === 0 || i === 3 ? -1 : 1, v = i < 2 ? -1 : 1;
      data[at++] = x + c * u * rx - s * v * ry;
      data[at++] = y + s * u * rx + c * v * ry;
      data[at++] = u;
      data[at++] = v;
      data[at++] = shapes[shape] + phase * .5;
      data[at++] = (rgb >> 16) / 255;
      data[at++] = ((rgb >> 8) & 255) / 255;
      data[at++] = (rgb & 255) / 255;
      data[at++] = alpha;
    }
  }

  line(x: number, y: number, toX: number, toY: number, width: number, rgb: number, alpha: number) {
    this.mark("spark", (x + toX) / 2, (y + toY) / 2, Math.hypot(toX - x, toY - y) * .59,
      width, Math.atan2(toY - y, toX - x), rgb, alpha);
  }
}

export function prepareChronicleBatch(gl: WebGLRenderingContext) {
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
  const vertices = gl.createBuffer(), indices = gl.createBuffer();
  const dispose = () => {
    gl.deleteBuffer(vertices);
    gl.deleteBuffer(indices);
    gl.useProgram(null);
    gl.deleteProgram(program);
  };
  if (!vertices || !indices) { dispose(); return; }
  const brush = new ChronicleBrush();
  const order = new Uint16Array(limit * 6);
  for (let i = 0; i < limit; i++) {
    const n = i * 4;
    order.set([n, n + 1, n + 2, n, n + 2, n + 3], i * 6);
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, brush.data.byteLength, gl.DYNAMIC_DRAW);
  const bounds = gl.getUniformLocation(program, "bounds");
  const attributes = ([["position", 2, 0], ["brush", 3, 2], ["color", 4, 5]] as const)
    .map(([name, size, offset]) => ({ loc: gl.getAttribLocation(program, name), size, offset }));
  gl.enable(gl.BLEND);
  return {
    brush, dispose,
    render(width: number, height: number, solid = false, clear = true) {
      gl.useProgram(program);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
      gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
      for (const { loc, size, offset } of attributes) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, offset * 4);
      }
      gl.blendFunc(gl.ONE, solid ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform2f(bounds, width, height);
      if (clear) gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, brush.data.subarray(0, brush.count * 4 * stride));
      gl.drawElements(gl.TRIANGLES, brush.count * 6, gl.UNSIGNED_SHORT, 0);
    },
  };
}
