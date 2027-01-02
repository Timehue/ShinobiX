import { mix, smooth } from "./sculpt.mjs";
import { sweepPath } from "./trail.mjs";

// The side profile runs through the occiput, socket, bridge and nasal
// cartilage. A section is perpendicular to the long axis of the skull.
// A positive cant tips the upper edge of the plane towards the nose.
const profiles = {
    boar: [
        [-106, 0, 8, 10], [-92, -1, 38, 40], [-69, 0, 51, 55], [-48, 0, 56, 58],
        [-26, 2, 52, 49], [-10, 3, 45, 42], [0, 4, 38, 38],
        [9, 7, 35, 33], [20, 13, 29, 30, 2], [34, 18, 25, 27, 2],
        [47, 21, 20, 24, 3], [59, 22, 16, 20, 3], [67, 22, 15, 19, 3],
    ],
    tapir: [
        [-101, 0, 8, 8], [-84, -3, 42, 47], [-71, -4, 55, 51], [-51, -3, 58, 53],
        [-31, -1, 56, 49], [-12, 4, 50, 44], [0, 6, 45, 39],
        [12, 6, 40, 35], [23, 10, 35, 32], [37, 13, 31, 27],
        [48, 19, 27, 24], [54, 25, 17, 20], [59, 24, 9, 13],
    ],
    horse: [
        [-98, -5, 6, 9], [-84, -7, 38, 31], [-65, -4, 53, 42], [-47, -1, 61, 45],
        [-26,-2,58,41,3], [-11, -1, 53, 37,7], [0, 1, 47, 34,9],
        [13,10,41,29,11], [26,22,36,28,14], [40,34,34,27,15], [55,44,32,26,16],
        [71,55,31,28,16], [79,64,29,26,16], [88,71,20,18,11], [94,72,9,7,3],
    ],
    bear: [
        [-105, 3, 8, 8], [-95, 4, 34, 33], [-75, 1, 49, 53], [-57, 0, 53, 59],
        [-34, 0, 54, 58], [-15, 1, 48, 52], [0, 4, 39, 44],
        [12,10,33,36], [20,14,29,33], [34,19,27,29], [47,20,24,26],
        [55,19,21,20], [61,18,14,15], [63,17,9,9],
    ],
};

export function longHead(s, pet) {
    const { design: d, head: h, portrait } = pet;
    const { muzzle, tusks, round } = d;
    const bear = pet.trim && muzzle === "bear";
    const mature = bear && pet.pace === "guardian";
    const [ex, ey] = h.eye;
    const [nx, ny] = h.nose;
    const [px, py, mx, my, ear, top, bottom] = portrait;
    const model = d.profile ?? profiles[muzzle];
    const [length, drop] = model.at(-1);
    const f = h.scale;
    const eyeDepth = model[6][3] * f;
    const pitch = (ny - ey)/drop;
    const projected = (mx - px) / ((nx - ex) * .76 + eyeDepth * .65);
    const bridge = z => ex + z * (z > 0 ? (nx - ex)/length : f);
    const level = y => ey + y * (y > 0 ? pitch : f);
    const plane = model.map(([z, y, radius, width, cant = 0]) => {
        // Leave the recessed nostrils clear of the end of the bridge.
        // The snout overlaps this ring along the full circumference.
        if (muzzle === "boar" && z === length) {
            return [nx-9*f,ny+13*f,nx-3*f,ny-13*f,17*f];
        }
        if (mature) {
            // A mature bear has a heavier brow, broad jowls and a
            // higher nose bridge. Keep the eye projection on its socket.
            const jaw = Math.exp(-(((z-33)/24)**2));
            const brow = Math.exp(-(((z+14)/26)**2));
            radius *= 1+.174*jaw+.079*brow;
            width *= 1+.227*jaw+.121*brow;
        }
        if (d.profile && d.leather && z === length && length > 100 && !d.trumpet) {
            // Tuck the muzzle under the nose leather, including the low detail rim.
            radius = Math.min(radius, d.leather[1] * .79);
            width = Math.min(width, d.leather[0] * .8);
        }
        return [bridge(z) - f*cant, level(y) + radius*f, bridge(z) + f*cant, level(y) - radius*f, width*f];
    });
    // Keep both eyes visible above the broad grazer muzzle when the
    // view turns from three-quarter to straight on. Widen the rear
    // cheek, angle the sockets forward and retain the nose width.
    const turn = d.socketTurn ?? 0;
    const eyeCurve = v => Math.exp(-(((v.z-ex)/f-turn) ** 2 / 188 + ((v.y-ey)/f) ** 2 / 108));
    const project = v => {
        const pupil = eyeCurve(v);
        const z = v.z - ex, y = v.y - ey;
        const a = y < 0 ? projected : (my - py)/(ny - ey);
        const center = turn ? f * turn * smooth((v.t-1)/3) * smooth((10.6-v.t)/3.3) : 0;
        const x = px + ((z-center)*.76 + (eyeDepth - Math.abs(v.d))*.65)*projected;
        const h = d.fineBill ? py+y*projected+Math.max(z,0)/(nx-ex)*(my-py-(ny-ey)*projected)
            : py + y * mix(a, projected, .71 * pupil);
        if (muzzle==="capybara") {
            // Present the front of the blunt muzzle almost square to the
            // portrait, preserving two distinct nostrils across the turn.
            const pad = smooth((v.t-8.13)/3.74);
            return s.face(mix(x,mx+2-1.29*Math.abs(v.d)+.183*(v.z-nx),pad),
                mix(h,my-16+1.53*(v.y-ny),pad));
        }
        if (d.leather) {
            const size = d.leather[2];
            const mask = smooth((x-mx+size*1.64)/(size*.81))*smooth((my-h+d.leather[3]*1.38)/(size*.62));
            return s.face(mix(x,mx-size*1.34+(x-mx)*.26,mask),h);
        }
        if (muzzle==="bear") {
            const inner = smooth((x - (mx - 46))/25)*smooth((my - h + 29)/18);
            return s.face(mix(x,mx-28 + (x-mx)*.37,inner),h);
        }
        return s.face(x, h);
    };
    s.sweep("skull",plane,"head",{
        sides:36, steps:3, chart:"skull",
        shape(v) {
            // Keep the brow over the eye and support the cheek below it.
            const wide = Math.exp(-(((v.z-ex)/f)**2/485));
            const ct = eyeCurve(v);
            v.d *= 1 + wide * (.114 * Math.exp(-((v.c-.43)**2)/.05) - .05 * ct);
            if (turn) {
                const cheek = Math.exp(-(((v.t-4.9)/1.8)**2));
                const bridge = Math.exp(-(((v.t-8.7)/1.95)**2));
                const height = Math.exp(-(((v.y-ey)/(27*f))**2));
                v.d *= 1 + height * (cheek*.17 - bridge*.22);
            }
            if (muzzle==="capybara" && v.t>10){
                const nostril = ((Math.abs(v.d)-20)/6)**2 + ((v.y-ny+1)/5.4)**2;
                v.z -= f*3.7*Math.exp(-nostril);
            }
        },
        map:(v,b) => {
            if (!b) return project(v);
            if (pet.trim && pet.id==="rare-1")
                return s.wild("frost",.08+.84*v.t/(model.length-1),.09+.81*Math.acos(v.c)/Math.PI);
            if (d.profile) {
                const k = v.t/(model.length-1);
                return s.cloth(d.vibrissae || v.c > .12 ? 0 : 2, .08+.84*k, .09+.81*Math.acos(v.c)/Math.PI);
            }
            if (bear && v.t < 4.9 && v.c < .12)
                return s.cloth(0,.12+v.t*.12+.079*v.s,.49-.33*v.c+.156*Math.sin(v.t*1.64+.83*v.s));
            if (v.t < 4.9 && v.c < .12) return s.cloth(0,.08+v.t*.13,.55-v.c*.43);
            if (v.c < .41 && muzzle==="boar") {
                return s.face(px - 51 + (v.t-8)*12 + 21*v.c,my - 22 - 54*v.c);
            }
            const t = (v.t-6)/(model.length-7);
            const field = Math.min(.82, .429 + t*.44);
            if (muzzle==="bear") return s.face(px-109+v.t*4,py+14+v.t*2-48*v.c);
            const u = px + (mx-px)*(field - .26*Math.abs(v.s));
            return s.face(u,py + (v.y-ey)*projected*.92 - (muzzle === "horse" ? 4 : 0));
        },
        // Keep a separate, continuous UV layer for the rear coat. Switching
        // tiles mid-blend draws a seam through the cheek and brow.
        overlay: pet.trim && pet.id==="rare-1" ? v=>[
            ...s.wild("moonstone",.04+.9*v.t/(model.length-1),.12+.76*Math.abs(v.s)),
            .6*smooth((v.c-.49)/.43)*smooth((9.42-v.t)/2.7),
        ] : muzzle === "boar" ? v => {
            // Unroll the bristled crown into the bridge. Keep the painted
            // eye socket beside the real tusk instead of stretching either
            // through the middle of the forehead.
            const t = smooth((v.t-2.44)/8.39);
            const center = Math.cos(Math.acos(v.c)*.92);
            const spread = (1-t)*58 + t*21;
            const u = px + (t-.52)*43 - spread*Math.abs(v.s);
            const q = py-99 + 64*t + 19*(1-center);
            return [...s.face(u, q), Math.max(smooth((v.c-.32)/.362),
                smooth((v.t-6.194)/1.39)*smooth((v.c+.35)/.61))];
        } : d.profile && !d.scales && pet.details?.coat != null ? v => [
            ...s.cloth(8, Math.min(.95, .05+.158*v.t), .07+.86*Math.acos(v.c)/Math.PI),
            smooth((5.03 - v.t - .24*v.c + .12*Math.sin(v.c*8)) / 2.26),
        ] : null,
        blend:v=>Math.max(
            smooth((4.34-v.t)/2.59)*smooth((.34-v.c)/.46),
            smooth((v.c-.38)/.53)*smooth((v.t-3.4)/2.2),
            muzzle === "boar" ? smooth((v.t-5.94)/1.16)*smooth((.403-v.c)/.17) : 0,
            d.profile ? smooth((-.58-v.c)/.32)*smooth((v.t-5.9)/2.63) : 0),
        groom: muzzle === "horse" || muzzle === "tapir" || d.scales ? null : {
            count: 814, style:(t,c,l)=> t < 6.7 && (t < 4.9 || Math.abs(c) > .47)
                ? { along:-1, across:.25*l, length: f*(muzzle === "boar" ? 18 : 14), lift:.213, spread:.12 } : null,
        },
    });
    if (muzzle === "boar" || muzzle === "bear") {
        const hog = muzzle === "boar", [tileX, tileY, width, height] = d.pad;
        const leather = (z,w,h) => [nx+(z-4)*f,ny+h*f,nx+(z+4)*f,ny-h*f,w*f];
        const disc = hog ? [leather(-12,17,14),leather(-5,21,16),leather(-1,22,18),
            leather(1.7,22,18),leather(2.9,19,16),leather(3.5,14,11),
            leather(3.8,9,7),leather(3.98,4,3),leather(4,.45,.5)]
            : [leather(-9,12,7),leather(-6,16,12),leather(-2,17,12),leather(2,14,10),
                leather(4,8,6),leather(5,.7,.8)];
        s.sweep("snout",disc,"head",{
            sides:hog ? 44 : 32,
            shape(v) {
                v.d *= hog ? 1 - v.c*.08 : .85 + .27*v.c;
                if (hog) {
                    const port = Math.abs(v.d)/f-10;
                    const depth = (v.y-ny)/f+port*.32;
                    const cavity = Math.exp(-(port*port*.077+depth*depth*.031));
                    v.z += .135*(ny-v.y) - f*cavity*4.39*smooth((v.t-3)/1.78);
                }
                else {
                    v.y -= 1.4*f;
                    v.z += 4.4*f;
                    if (mature) {
                        v.d *= 1.24;
                        v.y = ny+(v.y-ny)*1.18;
                    }
                }
            },
            map:v=>{
                const u=Math.abs(v.d)/f/(hog?22:17);
                if (hog) {
                    const outer = .43 + .57*smooth((v.t-.96)/2.68);
                    return s.face(tileX - width*(.05+.77*u*outer), tileY+height*(v.y-ny)/(f*18)*outer
                        + (tusks[4]>1 ? 13 : 10)*(u-.45));
                }
                return s.face(tileX-width*u/(mature ? 1.24 : 1),tileY+height*((v.y-ny)/f/(mature ? 1.18 : 1)+1.4)/17);
            },
        });
    }
    if (d.leather) {
        const [rx,ry,width,height,lean=0] = d.leather;
        const ring = (ax,t) => [nx+(ax-lean*t)*f,ny+t*ry*f,nx+(ax+lean*t)*f,ny-t*ry*f,t*rx*f];
        s.sweep("pad",[ring(-rx*.67,.74),ring(-rx*.39,.94),ring(-1,1),ring(1,.96),
            ring(rx*.3,.83),ring(rx*.46,.46),ring(rx*.52,.07)],"head",{
            sides:28,
            shape(v) {
                v.d *= 1+(d.trumpet ? -.06 : .21)*v.c;
                v.z += 2.8*f;
            },
            map:v=>s.face(mx - width * Math.abs(v.d)/(rx*f)*.86, my + height*(v.y-ny)/(ry*f)*.87),
        });
    }
    if (muzzle === "tapir") {
        // Seat the base behind the bridge. Broaden the first moving
        // ring so the snout rolls into the upper lip when it curls.
        const trunk = sweepPath(pet.trim ? [[527,889,12],[550,908,24,23],[563,929,20,19],
            ...d.trunk.slice(3)] : d.trunk);
        s.joint("proboscis","head",...d.trunk[1].slice(0,2));
        s.joint("lip","proboscis",...d.trunk[4].slice(0,2));
        s.sweep("trunk",trunk,[[0,"head"],[1,"head"],[3,"proboscis"],[5,"lip"]],{
            sides:22, steps:4,
            shape(v){ v.d *= 1 + .03 * Math.cos(11*v.t); },
            map:v=>pet.trim ? s.flank(mix(v.cz,v.z,.74)+v.s*3.1,mix(v.cy,v.y,.78)+.14*v.d)
                : s.flank(mix(v.cz,v.z,.91),mix(v.cy,v.y,.91)),
        });
    }
    for (const [sign,side] of [[1,"L"],[-1,"R"]]) {
        if (tusks) {
            const [u,v,width,height,bend] = tusks;
            const base = bridge(tusks[4] > 1 ? 49 : 42);
            const path = [[-5,32,7,16],[0,31,9,26],[4,27,9,35],[4,18,7,41],
                [-1,6,5,45],[-7,-4,3,46],[-15,-12,.21,46]].map(([a,b,r,lat]) =>
                [base + a*f*bend*.519,ny + f*(10+(b-32)*bend*.857),r*f*bend,r*f*bend,(lat-1)*sign*f]);
            s.sweep("ivory",sweepPath(path),"head",{ sides:14,steps:3,
                map:t=>s.face(u+width*(.53+t.c*.29+.21*Math.sin(t.t*.55)),v+height*(1-t.t/6)) });
        }
        if (d.noEar) continue;
        const bone="ear."+side, base=ex-(d.earRoot ?? 51)*f;
        s.joint(bone,"head",base,ey-21*f,sign*f*33);
        const points = d.pinna ?? (round ? [[0,-9,2,3,52],[.1,-8,9,10,51],[.26,-7,12,17,50],[.5,-5,16,21,48],
            [.78,-3,17,20,43],[1,-2,13,16,38],[1.26,2,7,10,32]]
            : [[0,1,1,1,43],[.12,-3,5,6,43],[.31,-7,10,10,42],[.55,-7,14,15,41],
                [.77,-5,16,17,38],[.91,-2,15,17,34],[1.25,-1,10,13,27]]);
        const ears = points.map(([t,a,b,r,l]) => [base+(a-b)*f,mix(d.brow[4],ey-24*f,t),
            base+(a+b)*f,mix(d.brow[4],ey-24*f,t),r*f,sign*l*f,t]);
        const soft = pet.trim && d.spring;
        s.sweep(bone,ears,[[3,bone],[6,"head"]],{ sides:soft?24:18,steps:soft?4:2,distanceSteps:soft?2:1,
            shape(v) {
                v.z -= Math.max(0,v.c)**3 * (soft?.48:.71) * v.radius;
                v.z -= sign*(v.d-v.lateral)*.41;
            },
            split: a=>a.c>0,
            map:(v,p)=> p ? s.face(ear+(d.earSlide ?? 0)*(v.other[0]-.5)-sign*v.s*v.radius*projected, mix(top+3,bottom,v.other[0]))
                : pet.trim && pet.id==="rare-1" ? s.wild("frost",.5+.42*v.s,.11+v.other[0]*.65)
                : s.cloth(pet.details?.coat != null ? 8 : 0, .5+.42*v.s,.18+v.other[0]*.59),
        });
    }
}
