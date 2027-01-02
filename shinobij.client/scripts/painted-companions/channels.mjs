import { elementalTrim } from "./elemental-trim.mjs";
import { surfaceSample } from "./surface.mjs";
import { Vector3 } from "three";
import { petElements, affinitySlot } from "./affinity.mjs";

// The visible energy has a shaped cross section. Sweep its painted ridge
// around existing bones in bind space so the underside and rear views have
// the same detail as the profile. No billboards or time-based UV motion.
export function inscribe(pet, mesh, low) {
    const slot = affinitySlot(pet.id);
    const element = petElements.get(pet.id);
    const { positions, indices, weights, uv, affinity, sections } = mesh;
    const at = i => new Vector3().fromArray(positions, i * 3);
    const pointOn = (part, along, angle = 0) => {
        if (pet.trim || pet.contour) return surfaceSample(part, along, angle, at, weights, uv);
        const col = Math.round(((angle + 1) % 1) * part.n) % part.n;
        const ring = Math.round(along * part.rings);
        const a = part.first + ring * part.stride + col;
        const b = part.first + ring * part.stride + (col + Math.floor(part.n / 2)) % part.n;
        return { p: at(a), mid: at(a).lerp(at(b), .5), skin: weights[a], sample: uv.slice(a * 2, a * 2 + 2) };
    };
    function filament(knots, tone = .33) {
        const first = weights.length;
        const n = low ? 4 : 8;
        let lateral;
        for (let k = 0; k < knots.length; k++) {
            const { p, r, skin, sample, light, edge = 1 } = knots[k];
            const front = knots[Math.min(k + 1, knots.length - 1)].p;
            const back = knots[Math.max(0, k - 1)].p;
            const tangent = front.clone().sub(back).normalize();
            if (!lateral || Math.abs(lateral.dot(tangent)) > .987) {
                lateral = Math.abs(tangent.x) > .91 ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
            }
            lateral.addScaledVector(tangent, -lateral.dot(tangent)).normalize();
            const up = tangent.clone().cross(lateral);
            for (let j = 0; j < n; j++) {
                const angle = Math.PI * j * 2 / n, a = Math.cos(angle), b = Math.sin(angle);
                const pos = p.clone().addScaledVector(lateral, r * a).addScaledVector(up, r * edge * b);
                positions.push(pos.x, pos.y, pos.z);
                weights.push(skin);
                uv.push(...sample);
                affinity.push(Math.round(51 + 194 * k / (knots.length - 1)), Math.round(255 * (tone + .185 * b)),
                    Math.round(255 * light * (.42 + .58 * Math.abs(a))), slot + 13);
                if (!k) continue;
                const i = first + (k - 1) * n, l = (j + 1) % n;
                indices.push(i + j, i + l, i + n + l, i + j, i + n + l, i + n + j);
            }
        }
        for (let j = 1; j < n - 1; j++) {
            const last = first + n * (knots.length - 1);
            indices.push(first, first + j + 1, first + j, last, last + j, last + j + 1);
        }
    }

    // Wrap the brush painting over a curved strip. Sample the underlying
    // skeleton at each row to keep the sweep registered as a tail bends.
    function trail(count, surface, flip = false, opacity = 1) {
        const step = low ? 2 : 4;
        const first = weights.length;
        for (let j = 0; j <= count; j++) {
            const u = j / count;
            for (let i = 0; i <= step; i++) {
                const t = i / step;
                const { p, skin, sample } = surface(u, t);
                weights.push(skin);
                positions.push(p.x, p.y, p.z);
                uv.push(...sample);
                affinity.push(Math.round(u * 255), Math.round(255 * (flip ? 1 - t : t)), Math.round(255 * opacity), slot + 19);
                if (!i || !j) continue;
                const q = first + j * (step + 1) + i;
                indices.push(q - step - 2, q - 1, q, q - step - 2, q, q - step - 1);
            }
        }
        mesh.flow.trail(first, count, step + 1);
    }
    function gauntlet(foot, sign, back) {
        const base = pointOn(foot, .51, .25);
        const radius = base.p.distanceTo(base.mid);
        const size = (back ? .84 : 1) * (pet.design?.polar ? .614 : pet.design?.headStudy ? .7 : 1);
        trail(low ? 6 : 12, (u, t) => {
            const turn = u * 2.93;
            const x = (Math.sin(turn) * .718 + u * .73 + .052) * sign;
            const lift = pet.trim || pet.contour ? u * (.07 + .16*u) : 0;
            const y = .042 + .49 * u * u + (1 - t) * (1.69 + .72 * u) - .27 * u + lift;
            const z = 1.16 * Math.cos(turn) - u * (element === "Earth" ? 1.03 : 1.54) + ((.5 - t) * .32);
            const p = base.mid.clone().add(new Vector3(x, y * size, z * size).multiplyScalar(radius));
            return { ...base, p };
        }, false, size);
        if (element !== "Earth") return;
        const main = [[.27,.44,.04,.17], [.83,.61,-.34,.36], [1.09,.92,-.88,.319], [1.37,1.51,-1.37,.019]];
        for (let branch = 0; branch < (back ? 1 : 2); branch++) {
            const parts = main.map(([x,y,z,w], i) => {
                const scale = back ? .82 : 1;
                if (branch) {
                    x *= 1.02;
                    z = z * .59 + .46;
                    y = y * .84 + .38;
                    w *= .73;
                }
                const p = new Vector3(x * sign, y * scale, z * scale).multiplyScalar(radius).add(base.mid);
                return { ...base, p, r: w * radius, light: i === 0 ? .09 : .41 - branch * .11, edge: 1.12 };
            });
            filament(parts, branch ? .72 : .39);
        }
    }

    function blaze(part, sign) {
        const hanging = pointOn(part, .69).mid.y < pointOn(part, .09).mid.y;
        const arc = hanging ? .5 : 0;
        const count = Math.max(3, Math.round(part.rings * .488));
        const start = Math.floor(part.rings * (hanging ? .284 : .131));
        const size = pet.pace === "pup" ? .97 : 1;
        trail(count, (u, t) => {
            const row = (start + u * count) / part.rings;
            const outside = pointOn(part, row, arc);
            const axis = outside.p.clone().sub(outside.mid);
            const flank = pointOn(part, row, .25);
            const width = flank.p.distanceTo(flank.mid);
            const radius = .51 + size * Math.sin(u * 2.64) * .49;
            const spread = radius * (1.977 - 2.413 * t);
            const p = outside.mid.clone().addScaledVector(axis, spread);
            p.x += sign * radius * width * (.44 + .82 * Math.sin(t * 2.25));
            return { ...outside, p };
        }, false, size);
    }
    // Trace the painted crest along each side of a curved tail. The
    // silhouette of the fire, arc or spray starts underneath the coat.
    // Use the perpendicular of the local taper (including curls) instead
    // of a plane fixed to the hip, so the paint bends with the last joint.
    function tailCrest(part) {
        const child=pet.pace==="pup";
        const large=pet.id.endsWith("-l")||pet.id.startsWith("legendary-");
        const current=element==="Water"||element==="Wind";
        const fire=element==="Fire";
        const arc=element==="Lightning";
        const lowProfile=pet.design?.river&&!pet.design?.seal;
        const roots=sections.filter(p=>p.name==="brush");
        const dense=roots.length>5;
        const start=arc?.357:current?.456:fire?.422:.61;
        const width=pointOn(part,.647,.25);
        const length=width.mid.distanceTo(width.p);
        const size=Math.max(.043,Math.min(.147,length*(dense?1.43:1.14)));
        const lift=(lowProfile?.86:1)*(child?.84:large?1.027:.951);
        const thin=pet.design?.muzzle==="rodent"&&element==="Lightning";
        const steps=thin?(low?16:36):low?9:18;
        for(const side of [-1,1]){
            trail(steps,(u,t)=>{
                const a=start+u*(.988-start);
                const ring=pointOn(part,a,side*.25);
                const high=pointOn(part,a,.5);
                const axis=high.p.clone().sub(high.mid).normalize();
                const phase=Math.sin(u*5.41+side*.649);
                const lateral=ring.p.distanceTo(ring.mid);
                const spread=(.13+.87*Math.sin(Math.PI*(.865*u+.091)))*(1-.934*u**7);
                const p=ring.mid.clone();
                const curtain=(.433+.36*Math.sin(t*Math.PI)+.31*u);
                p.x+=side*(lateral*(dense?1.159:1.015)*curtain+size*spread*.292);
                const reach=arc?.754:current?.883:fire?.866:.693;
                const crest=(.619-t)*reach*1.84+.24*phase;
                p.addScaledVector(axis,(lateral*.39+size*lift)*spread*crest);
                p.y+=size*lift*u*u*(fire?.683:arc?.483:.284);
                p.z-=size*lift*(u**4*(current?.91:.584)+.076*phase);
                return {...ring,p};
            },side<0,child?.719:fire?.794:.915);
        }
    }
    // A cluster of mineral shards grows through the spine of an earth
    // companion's brocade. The tapered facets follow each underlying row.
    function crystalRidge(part) {
        const middle = part.first + Math.floor(part.rings * .5) * part.stride;
        const half = at(middle).distanceTo(at(middle + part.n)) * .5;
        // A tapir's low keel continues along the whole saddle. A wombat
        // carries a wide, shallow cluster over the shoulders instead.
        const keel = pet.trim && pet.design?.muzzle === "tapir";
        const fan = pet.trim && pet.design?.muzzle === "wombat";
        const count = keel ? 7 : pet.pace === "guardian" ? 5 : 3;
        for (let i = 0; i < count; i++) {
            const progress = i / (count - 1);
            const distance = keel ? .22 + progress*.66 : fan ? .47 + progress*.23 : .31 + i * .45 / (count - 1);
            const row = Math.round(distance * part.rings);
            const lateral = keel ? .5 : fan ? .12 + progress*.76 : .5 + .18 * (i % 2);
            const offset = part.first + row * part.stride + Math.round(lateral * part.n);
            const root = at(offset);
            const dir = i % 2 ? 1 : -1;
            const size = half * (keel ? .43 + .83 * progress : .74 + .69 * Math.sin(Math.PI * i / count));
            const axis = keel ? new Vector3(0, 1.13, -.49) : fan
                ? new Vector3((progress-.5)*2.19, .72, -.65) : new Vector3(dir*.35, 1, -.84);
            const shape = [[-.22, .07], [.18, .32], [.58, .28], [1.05,.018]];
            const knots = shape.map(([height, radius], j) => ({
                p: root.clone().addScaledVector(axis, height * size),
                r: radius * size, edge: .92, light: [.01,.095,.54,.96][j],
                skin: weights[offset], sample: uv.slice(2 * offset, 2 * offset + 2),
            }));
            filament(knots, .28 + i * .106);
            if (i % 2 === 0) {
                trail(low ? 4 : 7, (u,t) => {
                    const radial = Math.sin(Math.PI * u);
                    const p = keel || fan ? root.clone().addScaledVector(axis, size * (.25 + .74*u))
                        .addScaledVector(new Vector3(.12*radial, -.21*t, .23*t), size)
                        : root.clone().addScaledVector(new Vector3(-.07 + .41 * u + .21 * radial,
                        u * .9 + .24 - t * .58, -.84 * u + .32 * t + .22 - .35 * radial), size);
                    return { p, skin: weights[offset], sample: knots[0].sample };
                });
            }
        }
    }
    // The outer beam carries a larger brush mark than the lateral points.
    // Its axis follows the two end points of the real horn, even on the
    // forward-facing lance. Each tip flickers into its own short brush.
    function wake(part, radius, extension) {
        const near = pointOn(part, .21), far = pointOn(part, .956);
        const direction = far.mid.clone().sub(near.mid);
        const lift = new Vector3(0, -direction.z, direction.y).normalize();
        if (lift.y < 0) lift.negate();
        const side = Math.sign(far.mid.x) || 1;
        if (part.name === "stone horn") {
            // Curl the flame around the horn. One flat plane almost
            // disappears in a frontal shot and cuts across a hooked tip.
            const hot = pet.design.lava;
            const reach = far.mid.clone().sub(pointOn(part, .766).mid);
            const size = radius * (hot ? .789 : 1.18);
            trail(low ? 8 : 18, (u,t) => {
                const a = pointOn(part, .283+.669*u);
                const p = a.mid.clone().addScaledVector(reach, u**3 * (hot ? .984 : .579));
                const angle = u*1.83-.246+t*.912;
                const base = Math.min(1,.231+u*2.41);
                const width = size * (t-.47)*2.314*base;
                p.x += side * (width*Math.sin(angle) + size*(.171+.527*Math.sin(2.68*u)));
                p.z += width*Math.cos(angle) - size*.418*u;
                p.y += size*((.44-t)*u+.346*u*u);
                return {...a,p};
            });
            return;
        }
        const solar = pet.trim && pet.id === "mythic-3" && part.rings / part.steps >= 6;
        trail(solar ? (low ? 15 : 32) : low ? 4 : 8, (u, t) => {
            const base = pointOn(part, .21 + .746 * u);
            const curved = pet.trim && part.name === "antler";
            const p = curved ? base.mid.clone().addScaledVector(
                far.mid.clone().sub(pointOn(part, .77).mid), extension * u ** 5)
                : near.mid.clone().addScaledVector(direction, u * (1 + extension));
            p.addScaledVector(lift, (1.21 - 2 * t + .32 * Math.sin(u * 5.2)) * radius);
            p.x += radius * side * (.36 + .55 * u - .42 * t);
            return { ...base, p };
        });
    }
    if (pet.design?.flight && pet.design.skull) {
        // Each wing has three banks of seven feathers. Trace a long arc
        // over the exposed leading edge and a shorter one under the fold.
        const primaries = sections.filter(p => p.name === "primary");
        const fan = sections.filter(p => p.name === "tail");
        for (let i = 0; i < primaries.length; i++) {
            const part = primaries[i], slot = i % 21;
            if (element === "Earth" && slot <= 6) {
                const middle = pointOn(part,.47);
                const r = middle.mid.distanceTo(middle.p);
                const sign = Math.sign(middle.mid.x);
                const facets = [[.34,.01,.047], [.51,.49,.27], [.72,.69,.374], [.86,.81,.297], [1,1.139,.006]];
                filament(facets.map(([along,x,width], k) => {
                    const row = pointOn(part,along);
                    const p = row.mid.clone();
                    p.x += sign * r * x;
                    p.y += (slot - 3) * x * r * .15;
                    p.z -= r * x * (.69 + .371 * (slot % 2));
                    return { ...row, p, r: r*width, light:[.03,.29,.54,.83,.99][k], edge:.916 };
                }), .23 + slot*.087);
                continue;
            }
            if (slot !== 0 && slot !== 6 && slot !== 17) continue;
            const base = pointOn(part, .41);
            const radius = base.p.distanceTo(base.mid);
            const sign = Math.sign(base.mid.x);
            const signY = slot === 0 ? 1 : -1;
            const size = slot === 17 ? .84 : 1.26;
            // One strip sample per ring. Repeated indices would fold
            // a strip onto itself and cut straight across the painted tip.
            const first = Math.max(1,Math.round(part.rings * .18));
            trail(part.rings - first, (u,t) => {
                const a = pointOn(part, u + (1-u)*first/part.rings);
                const p = a.mid.clone();
                p.x += sign * radius * (.56 + .79*Math.sin(t*2.91) + .362*u);
                p.y += signY * radius * (2.252 - t*3.04 + .41*Math.sin(u*6.72)) * size;
                p.z -= radius * (1.93*u*u + .57*(1-t));
                return { ...a, p };
            });
        }
        for (const part of [fan[0], fan[pet.design.fire ? 6 : 8]]) {
            const mid = pointOn(part,.56);
            const r = mid.p.distanceTo(mid.mid);
            const count = Math.max(5, Math.round(part.rings * .72));
            trail(count, (u,t) => {
                const a = pointOn(part, 1 - (1-u)*count/part.rings);
                const p = a.mid.clone();
                p.x += Math.sign(mid.mid.x)*r*(.97 - t*.54 + .45*Math.sin(3.14*u));
                p.y += r * (2.39 - t*3.03 + .62*u*u);
                p.z -= r * 1.92*u*u;
                return { ...a, p };
            });
        }
        const crown = sections.filter(p => p.name === "crown vane" || p.name === "ear feather"
            || p.name === "crest streamer" || p.name === "quail plume");
        for (const part of crown) {
            if (part.name === "ear feather" && crown.indexOf(part) % 3 !== 0) continue;
            if (part.name === "crown vane" && part !== crown[1]) continue;
            if (part.name === "crest streamer" && crown.indexOf(part) % 3 !== 1) continue;
            const middle = pointOn(part,.45);
            const width = middle.mid.distanceTo(middle.p);
            const count = Math.max(4,Math.round(part.rings*.66));
            trail(count, (u,t) => {
                const a = pointOn(part, 1 - (1-u)*count/part.rings);
                const p = a.mid.clone();
                p.x += width * (.82-t)*.693;
                p.y += width * (1.77-2.319*t+u*u*.73);
                p.z -= width * u*u*(part.name === "quail plume" ? -1.09 : 1.27);
                return { ...a, p };
            });
        }
    }
    // Carry a breaker along a fin or paddle. Follow its upper edge even
    // when the joint turns the flattened blade on end. The centre and
    // the strip share the same spine weights at every bend.
    function ripple(part, start, end, breadth, side) {
        const count = Math.max(4, Math.round(part.rings * Math.abs(end-start)));
        trail(count, (u,t) => {
            const a = pointOn(part, start + (end-start)*u);
            const high = a.p.clone().sub(a.mid);
            if (high.y < 0) high.negate();
            const p = a.mid.clone().addScaledVector(high, .71-.55*t);
            p.x += side * breadth * (.21 + .7*Math.sin(Math.PI*u) + .2*(1-t));
            p.y += breadth * (.26 + (1.34+.49*Math.sin(u*4.81))*u - 1.76*t + .52);
            p.z -= breadth * (.69*u + .81*u*u - .46*t);
            return { ...a, p };
        });
    }
    // The shoulder caps and gauntlets use different bones. Grow the
    // mineral plates through the cap and carry the loose edge along the
    // arm, so that each remains attached even with the elbows bent.
    function regalia(part, name, d, sign) {
        if(name==="mineral"&&sections.filter(p=>p.name===name).indexOf(part)%3===1)
            wake(part,.041,.23);
        if(name==="shoulder"&&!d.stone){
            trail(low?7:13,(u,t)=>{
                const a=pointOn(part,.846-.56*u,.25);
                const w=a.mid.distanceTo(a.p);
                const p=a.mid.clone();
                const turn=u*5.214-1.465;
                p.x+=sign*w*(.256+Math.cos(turn)*1.043);
                p.z+=w*(1.072*Math.sin(turn)-.206*u);
                p.y+=w*(.175+u*u-.751*t);
                return {...a,p};
            });
        }
        if(d.treant&&name==="leaf"&&sections.filter(p=>p.name==="leaf").indexOf(part)%7===1)
            ripple(part,.23,.98,.053,sign);
        if(d.frost&&name==="crown lock"&&sections.filter(p=>p.name===name).indexOf(part)%5===1)
            wake(part,.028,.186);
    }
    function paddleCrest(part, sign) {
        const start = pointOn(part,.42), tip = pointOn(part,1);
        const length = start.mid.distanceTo(tip.mid);
        const axis = tip.mid.clone().sub(start.mid).normalize();
        const cross = axis.clone().cross(new Vector3(1,0,0)).normalize();
        const front = part.name === "arm";
        if (front ? cross.y < 0 : cross.z > 0) cross.negate();
        const radius = pointOn(part,.67,.25);
        const width = radius.mid.distanceTo(radius.p);
        // Anchor at each distinct ring. Narrow the spray at the trailing
        // end and curve it away from the fin as the paddle rolls.
        const first = Math.max(1, Math.round(part.rings*.42));
        trail(part.rings-first, (u,t) => {
            const a = pointOn(part, (first+(part.rings-first)*u)/part.rings);
            const spread = (.51-t) * (.16+.84*Math.sin(Math.PI*(.109+.891*u))) * (1-.958*u**5);
            const diving = front && pet.trim && pet.design?.ocean;
            const p = a.mid.clone().addScaledVector(axis, length * ((diving ? .14 : .329)*u*u+.084*spread));
            // The bottom of the wave starts inside the leading edge, well
            // above the ventral side which bears weight as the fin rolls.
            const lip = front && (pet.trim || pet.contour) ?
                (diving ? .19 : .146) + .44 * Math.max(0, -spread) : 0;
            p.addScaledVector(cross, length * (.091+.834*spread+.135*Math.sin(5.638*u)+.259*u**4+lip));
            p.x += sign * width * (.78+.25*Math.sin(3.2*u)-.56*u*u);
            if (front && pet.design?.seal) {
                // The foamy edge lifts above the paddle. Sink the underside
                // of each breaker into its own moving ring so it rises out
                // of the flipper, including when viewed from dead ahead.
                const heel = Math.min(1, .22 + 1.29*t*t);
                const seam = Math.max(0, 1 - (u/(diving ? .934 : .82))**3);
                p.lerp(a.mid, .85*heel*seam);
            }
            return { ...a, p };
        });
    }
    // Trace the rim directly on the animated plume. Reuse each ring's
    // actual weights, including the blend into its secondary joint.
    for (const part of sections) {
        if (part.name !== "shoulder plume") continue;
        const knots = [];
        const length = pointOn(part, 0).mid.distanceTo(pointOn(part, 1).mid);
        for (let i = 0; i <= part.rings; i++) {
            const u = i / part.rings;
            const sample = pointOn(part, u, .065);
            const profile = Math.sin(u * Math.PI);
            knots.push({ ...sample, r: length * (.002 + .038 * profile),
                light: Math.min(1, u * 3), edge: .71 });
        }
        filament(knots, element === "Lightning" ? .57 : .38);
    }
    // Draw the flames on the three moving tips. The paint inherits
    // the delayed rotation of each lock and disappears into its root.
    if(pet.regal&&pet.id==="legendary-15"){
        const tuft=sections.filter(q=>q.name==="brush");
        for(const i of [0,3,6]){
            const part=tuft[i], dir=i===6?1:-1;
            const tip=pointOn(part,.989), start=pointOn(part,.411);
            const reach=tip.mid.distanceTo(start.mid);
            trail(low?9:22,(u,t)=>{
                const ring=pointOn(part,.327+.673*u,dir*.25);
                const p=ring.mid.clone().lerp(ring.p,Math.min(1,1.75*u));
                const edge=(1-t*2)*.179+.083*Math.sin(7*u+i);
                p.x+=dir*reach*(.029+.116*u+.386*edge)*u;
                p.z+=reach*(edge+.171*u*u*dir);
                p.y+=reach*(.332*u**4+.243*edge);
                return {...ring,p};
            },dir<0,.903);
        }
    }
    if (pet.trim) elementalTrim(pet.trim, element, sections, at, weights, uv, filament, low);
    // The portrait can have a different tail count from an earlier study.
    // Direct the energy along the actual brush, plumes or venom spines.
    const fanTail=pet.character&&sections.some(p=>p.name==="plume");
    if(pet.character&&!fanTail&&!pet.design?.quills&&pet.id!=="rare-45") {
        const barbs=sections.filter(p=>p.name==="tail barb");
        if(barbs.length) {
            for(const part of barbs) {
                const a=pointOn(part,.05), b=pointOn(part,.94);
                wake(part,a.mid.distanceTo(b.mid)*.29,.39);
            }
        } else {
            const tail=sections.find(p=>p.name==="tail");
            if(tail)tailCrest(tail);
        }
    }
    if(pet.character&&pet.design?.quills) {
        const quills=sections.filter(p=>p.name==="quill");
        for(const [i,q] of quills.entries()){
            if(i%9!==2&&i%9!==6||i<quills.length-18)continue;
            const first=pointOn(q,.1),end=pointOn(q,.94);
            wake(q,first.mid.distanceTo(end.mid)*.171,.196);
        }
    }
    // The ears lead a hare's jump. Let the little frost vanes follow
    // their tips instead of anchoring an effect to the stationary head.
    if(pet.character && (pet.id==="standard-1" || pet.id==="rare-1")){
        for (const part of sections.filter(p=>p.name.startsWith("ear."))) {
            const side = Math.sign(pointOn(part,.54).mid.x);
            for(const edge of [-1,1])trail(low?8:16,(u,t)=>{
                const sample=pointOn(part,.314+.686*u,edge*.25);
                const p=sample.p.clone(), fan=Math.sin(Math.PI*u*.82);
                p.x+=edge*.019*fan*(.61-t)+side*.004*u;
                p.z-=fan*(.016+(.032+.023*u)*t)+.036*u*u;
                p.y+=.036*u*u*(t+.34);
                return {...sample,p};
            },side<0,.879);
        }
    }
    if (pet.character && (pet.id==="standard-9" || pet.id==="rare-9")) {
        const spikes=sections.filter(q=>q.name==="mantle"||q.name==="spirit crest");
        for (const [i,part] of spikes.entries()) {
            if(i%5===2 || i%5===1 || i%5===3) continue;
            const length=pointOn(part,0).mid.distanceTo(pointOn(part,1).mid);
            wake(part,.186*length,.28);
        }
    }
    if(pet.character&&(pet.id==="rare-46" || pet.id==="rare-47")) {
        const ridge=sections.filter(p=>p.name==="mantle");
        for (const [i,part] of ridge.entries()) {
            const length=pointOn(part,0).mid.distanceTo(pointOn(part,1).mid);
            if(i%2===0 || pet.id==="rare-47")wake(part,.43*length,.42);
        }
    }
    if (pet.trim && pet.id === "starter-lightning-l") {
        elementalTrim(["brow lock", 2, .42, .8], element, sections, at, weights, uv, filament, low);
        for (const lock of sections.filter(p => p.name === "brow lock")) {
            const length = pointOn(lock, 0).mid.distanceTo(pointOn(lock, 1).mid);
            if (length > .12) wake(lock, length * .13, .22);
        }
    }
    const horns = sections.filter(p => p.name === "antler");
    if (pet.design?.tine) {
        const longest = Math.max(...horns.map(h => pointOn(h, 0).mid.distanceTo(pointOn(h, 1).mid)));
        for (const part of horns) {
            const length = pointOn(part, 0).mid.distanceTo(pointOn(part, 1).mid);
            if (length >= .76 * longest) wake(part, length * (pet.id==="legendary-3" ? .047 : pet.trim ? .092 : .172), .416);
            else if (length > .22 * longest) wake(part, length * (pet.id==="legendary-3"?.105:.27), .37);
        }
    }
    for (const part of sections) {
        const d = pet.design;
        const name = part.name.replace(/\.[LR]$/, "");
        if (name === "mineral" && (pet.id === "rare-5" || pet.id === "standard-45")) {
            const start = pointOn(part,0).mid, tip = pointOn(part,1).mid;
            wake(part, start.distanceTo(tip) * .36, .37);
        }
        if (d?.seal || d?.line || d?.fish) {
            const sign = Math.sign(pointOn(part,.63).mid.x) || 1;
            if (name === "fluke" && d.seal && d.ocean) {
                // The split fin points forward and up as the spine coils.
                // Follow that curve through the fork and curl over its tip.
                const first = Math.round(.16*part.rings);
                trail(part.rings-first, (u,t)=>{
                    const a = pointOn(part,(first+(part.rings-first)*u)/part.rings);
                    const p = a.mid.clone();
                    const arch = Math.sin(Math.PI*u);
                    const width = (.5-t)*(.17+.84*arch)*(1-.92*u**6);
                    p.y += .024+.037*arch+.014*u+.081*width;
                    p.x += sign*(.007+.041*arch+.019*u+.008*width);
                    p.z += .046*u*u-.017*arch+.032*width;
                    return { ...a, p };
                });
            }
            else if (name === "arm" || name === "fluke" && d.seal) paddleCrest(part,sign);
            else if (name === "fluke") ripple(part,.22,1,d.ocean?.048:.081,sign);
            if (name === "dorsal") ripple(part,d.eel?.87:.13,d.eel?0:1,d.eel?.091:.073,sign);
            if (name === "tail" && !d.ocean) {
                // Keep the flame on the line of the taper, including the
                // turn where the tail curls back towards the shoulders.
                const rings = Math.round(.35 * part.rings);
                for (const side of [-1,1]) trail(rings, (u,t) => {
                    const a = pointOn(part,(1-u)*rings/part.rings,.25);
                    const across = a.mid.distanceTo(a.p);
                    const p = a.mid.clone();
                    const taper = (1-u*u);
                    p.x += side * (across*.69+.019*taper);
                    p.y += (.036+across*.77) * (.68 - 1.36*t) + .034*Math.sin(Math.PI*u);
                    p.z -= .027*Math.sin(5.76*u) + .011*t;
                    return { ...a, p };
                });
            }
            if (name === "glass fin" || name === "foamy fin" || name === "horn") {
                const length = pointOn(part,1).mid.distanceTo(pointOn(part,0).mid);
                wake(part, length*.285, .274);
            }
            if (name === "streamer" || name === "antler" && !d.claws && part.rings/part.steps > 6)
                ripple(part,.25,1,d.flowing?.026:.039,sign);
        }
        if (d?.bat && name === "ear") wake(part,.032,.11);
        if (d?.bat && name === "wing finger") {
            const sign=Math.sign(pointOn(part,.58).mid.x)||1;
            trail(low?6:10,(u,t)=>{
                const a=pointOn(part,.51+.47*u);
                const p=a.mid.clone();
                p.x+=sign*.039*u*u;
                p.y+=.043*(.41-t)*Math.sin(Math.PI*u);
                p.z+=.034*(1-2*t)*Math.sin(Math.PI*u);
                return {...a,p};
            });
        }
        if (d?.duck) {
            if (name === "plume" && part.rings / part.steps > 7)
                ripple(part,.27,.986,.064,Math.sign(pointOn(part,.38).mid.x)||1);
            if (name === "primary" && sections.filter(p=>p.name===name).indexOf(part)%7===2)
                ripple(part,.31,.98,.072,Math.sign(pointOn(part,.42).mid.x));
        }
        if (d?.ape && name === "crystal" && sections.filter(p=>p.name===name).indexOf(part)%2===0) wake(part,.038,.317);
        if (d?.monkey && name === "zephyr" && sections.filter(p=>p.name===name).indexOf(part)%3===0) {
            wake(part,.03,.341);
        }

        if (d?.monkey && name === "brush") {
            ripple(part,.09,.984,.086,Math.sign(pointOn(part,.42).mid.x)||1);
        }
        if (d?.storm && name==="tail") {
            for (const side of [-1,1]) ripple(part,.39,.983,.127,side);
        }
        if (d?.kraken && name === "tendril") {
            // Curl around the rotating normal of the arm, including the
            // upside-down tip. Flipping this vector at the horizon tears
            // the sheet when an arm loops back on itself.
            const sign=Math.sign(pointOn(part,.58).mid.x) || 1;
            trail(low?13:40,(u,t)=>{
                const a=pointOn(part,.243+.741*u,sign*(.064-.188*t+.051*Math.sin(u*4.73)));
                const p=a.p.clone();
                const out=p.clone().sub(a.mid).normalize();
                const fan=Math.sin(u*Math.PI);
                p.addScaledVector(out,(-.006+.049*fan)*(1-t));
                p.y+=.036*u*u*(1-t);
                p.x+=sign*.035*(1-t)*fan;
                return {...a,p};
            });
        }
        if (d?.dragon || d?.upright || d?.thorax) {
            const sign = Math.sign(pointOn(part,.58).mid.x) || 1;
            if (d.upright) regalia(part, name, d, sign);
            if (name === "stone horn" || name === "peak" && Math.abs(pointOn(part,.27).mid.x)<.04
                || name === "horn" || name === "antler" && part.rings/part.steps >= 6
                || name === "antenna") {
                const len = pointOn(part,0).mid.distanceTo(pointOn(part,1).mid);
                const stone=d.massive&&!d.lava;
                wake(part, len * (stone?.127:.342), stone?.127:.33);
            }
            if (name === "tail") for (const side of [-1,1]) ripple(part,.37,.97,d.frost?.041:d.dragon?.086:.046,side);
            if (d.crab && name === "pincer") {
                trail(low ? 10 : 21, (u,t) => {
                    const a=pointOn(part,.07+.926*u);
                    const p=a.mid.clone();
                    const rise=Math.sin(2.737*u);
                    p.x+=sign*((.51-t)*.126+.041)*Math.cos(1.593*u);
                    p.y+=rise*(.179-.193*t);
                    p.z+=.064*(t-.5)-.046*rise;
                    return {...a,p};
                });
            }
            if (name === "palm" && !d.stone) ripple(part,0,.99,.071,sign);
            if (name === "wing finger" && (sections.filter(p=>p.name===part.name).indexOf(part)%3===0))
                ripple(part,.08,.99,.064,sign);
            if (name === "wing_high" || name === "wing_low") ripple(part,.31,.99,.115,sign);
            if (name === "ribbon" || name === "temple") ripple(part,.07,.98,.049,sign);
            if (name === "elytra") for (const side of [-1,1]) ripple(part,.88,.16,.157,side);
        }
        if ((d?.cranium || d?.frog) && part.name === "palm") {
            gauntlet(part, Math.sign(pointOn(part,.46).mid.x), true);
        }
        if (d?.cranium && part.name === "tail") {
            for (const sign of [-1,1]) blaze(part,sign);
            const count = Math.max(4, Math.floor(part.rings * .36));
            const width = pointOn(part,.42);
            const height = Math.max(width.mid.distanceTo(width.p), pointOn(part,.63).mid.distanceTo(pointOn(part,.63).p));
            trail(count, (u,t) => {
                const root = pointOn(part, 1 - (1-u) * count / part.rings);
                const p = root.mid.clone();
                if (pet.trim) {
                    // Seat the filament on the paddle edge before lifting
                    // the last part above the tip. Follow its tail joints.
                    const radius = root.mid.distanceTo(root.p);
                    const bend = Math.sin(Math.PI*u);
                    p.x += height * u * .18;
                    p.y += (radius*.67+height*(.22+u*1.28))*(1-t) - .31*radius*t;
                    p.z -= height * (u*.41+bend*.25);
                } else {
                    p.x += height * u * .23;
                    p.y += height * ((1-t) * (1.31 + u) - t * .28);
                    p.z += height * u * .32;
                }
                return { ...root, p };
            });
        }
        if (d?.frog && part.name === "thigh") {
            const sign = Math.sign(pointOn(part, .44).mid.x);
            const count = Math.max(4, Math.round(part.rings*.55));
            trail(count, (u,t) => {
                const step = pointOn(part, .125 + u * count / part.rings, .25);
                const r = step.p.distanceTo(step.mid);
                const p = step.mid.clone();
                p.x += r * sign * (.92 + Math.sin(t*Math.PI)*.21);
                p.y += r * (1.65 - t * 2);
                return { ...step, p };
            });
        }
        if ((pet.id === "standard-16" || pet.id === "legendary-8") && part.name.startsWith("ear.")) {
            const tip = pointOn(part, .02), base = pointOn(part, .74);
            const length = tip.mid.distanceTo(base.mid);
            const sign = Math.sign(base.mid.x);
            trail(low ? 5 : 10, (u,t) => {
                const row = pointOn(part, .74 - u * .72);
                const p = row.mid.clone();
                p.x += length * sign * (.135 + .36 * (1 - t) * u);
                p.y += length * (.12 * u + .13 - t * .15);
                p.z += length * (.42 - .83 * t - .09 * u * u);
                return { ...row, p };
            });
        }
        if (!pet.regal && !pet.character && /^(front|hind)_paw\.[LR]$/.test(part.name)) {
            gauntlet(part, part.name.endsWith(".L") ? 1 : -1, part.name.startsWith("hind"));
        }
        if (element === "Earth" && part.name === "brocade" && !pet.design?.quills && !pet.design?.scales && !pet.design?.quartz) {
            crystalRidge(part);
        }
        if (fanTail ? part.name==="tail" || part.name==="plume" : part.name==="plume" && pet.design?.fan) {
            // A cluster of intersecting tails needs separate, slender wakes
            // that travel with each tip. Keep the shafts readable between them.
            const flare = pointOn(part, .54);
            const radius = flare.p.distanceTo(flare.mid)*(fanTail?.694:1);
            const count = fanTail ? (low?5:10) : Math.max(3, Math.floor(part.rings * .53));
            for (const sign of [-1,1]) trail(count, (u,t) => {
                const row = pointOn(part, fanTail?.735+.26*u:.43 + u * count / part.rings);
                const width = .19 + .79 * Math.sin(Math.PI * (u * .81 + .18));
                const p = row.mid.clone();
                p.x += radius * sign * width * (.86 + .31 * Math.sin(Math.PI * t));
                p.y += radius * (1.19 - 1.95*t) * width;
                p.z -= radius * u * u * .65;
                return { ...row, p };
            });
        }
        if (part.name === "tail" && !pet.character && pet.design?.fan && part.rings >= 5) {
            const count = Math.max(3, Math.round(part.rings * .4));
            for (const sign of [-1,1]) trail(count, (u,t) => {
                const along = (Math.round(part.rings * .49) + u * count) / part.rings;
                const outer = pointOn(part, along, .25);
                const radius = outer.mid.distanceTo(outer.p);
                const p = outer.mid.clone();
                p.x += sign * radius * (.902 + .216 * Math.sin(t * Math.PI));
                p.y += radius * (.61 - 1.14 * t);
                return { ...outer, p };
            });
        }
        if (part.name === "tail" && !pet.design?.fan && !pet.design?.polar && pet.tail && pet.portrait && part.rings >= 5) {
            if (pet.regal || pet.character || pet.trim && pet.id==="rare-42") continue;
            for (const sign of [-1, 1]) blaze(part, sign);
        }
    }
}
