import { petElements } from "./affinity.mjs";

// The shapes are in eye space. Depth, rise and lateral displacement trace
// a centre line. A separate solid cross section turns with that line.
export function elementalMane(s, pet) {
    const element = petElements.get(pet.id);
    const d = pet.design ?? {};
    const [eye, level] = pet.head.eye;
    const scale = pet.portrait[8];
    const pup = pet.pace === "pup";
    const broad = d.muzzle && !d.horse;
    const fullness = pet.pace === "guardian" ? 1.12 : pup ? .79 : 1;
    const side = d.river || d.vibrissae ? .79 : 1;
    const high = d.tine || d.horns || d.halo ? .58 : 1;
    function strand(path, shade, sign = 1, stone = false) {
        const rows = path.map(([z, y, x, w, width = w], i) => {
            const q = path[Math.max(i - 1, 0)], r = path[Math.min(path.length - 1, i + 1)];
            const a = Math.atan2(r[1] - q[1], r[0] - q[0]);
            const flare = 1 + (fullness - 1) * i / (path.length - 1);
            const depth = eye + scale * (-30 + (z + 30) * flare);
            const up = level - scale * (y + (broad && y > 8 ? 8 : 0) + Math.max(0, y - 37) * (high * flare - 1));
            const dz = w * Math.sin(a) * scale, dy = w * Math.cos(a) * scale;
            return [depth - dz, up - dy, depth + dz, up + dy, width * scale, x * sign * scale * side];
        });
        s.sweep("spirit crest", rows, "head", {
            sides: stone ? 6 : 12, steps: stone ? 1 : 3,
            distanceSteps: pet.contour && d.slick ? 2 : 1,
            streak: [shade, 1, stone ? .31 : .18, .986],
            map: v => s.chart("skull", .34 + .2 * v.t / (rows.length - 1), .171 - .089 * v.c),
        });
    }

    if(pet.contour && d.seal) {
        if(pet.id==="rare-31") {
            for(const sign of [-1,1]){
                strand([[-21,31,17,10],[-36,52,23,16],[-51,71,30,11],[-78,95,36,.2]],.381,sign,true);
                strand([[-36,8,39,5],[-58,13,56,10],[-77,23,68,8],[-104,41,76,.17]],.58,sign,true);
                strand([[-53,-5,26,8],[-74,0,47,11],[-96,6,54,7],[-124,19,59,.15]],.263,sign,true);
            }
            strand([[-7,23,0,14],[-15,44,0,19],[-21,71,0,13],[-40,109,0,.14]],.572,1,true);
        }else{
            strand(pup ? [[-23,27,0,5],[-25,53,1,14,16],[-36,76,0,12],[-59,82,-4,9],
                [-75,76,-5,5],[-84,85,-6,.24]] :
                [[-12,25,2,6],[-20,43,0,11,13],[-35,55,-2,10],[-52,61,-4,7],[-66,58,-4,4],
                    [-79,65,-2,.15]],.56);
            if(!pup) for(const sign of [-1,1]){
                strand([[-26,21,18,5],[-42,40,33,9],[-66,43,40,12],[-93,38,42,8],
                    [-116,41,42,5],[-130,57,40,.24]],.293,sign);
                strand([[-48,1,32,8],[-61,7,48,12],[-83,15,57,10],[-113,17,62,7],[-128,33,65,.27]],.72,sign);
            }
        }
        return;
    }
    if (pet.trim && pet.id==="rare-1"){
        // Break the ice along the low edge of the swept-back ears.
        for(const sign of [-1,1]){
            strand([[-18,12,32,7],[-38,20,51,9],[-61,33,60,8],[-103,48,70,.11]],.31,sign,true);
            strand([[-34,2,32,7],[-53,7,47,12],[-76,14,58,8],[-129,34,62,.1]],.68,sign,true);
            strand([[-48,-8,24,5],[-61,-5,43,9],[-78,0,50,7],[-105,9,61,.15]],.48,sign,true);
        }
        strand([[-9,22,0,7],[-20,38,1,9],[-37,51,3,10],[-69,68,7,.18]],.27,1,true);
        return;
    }
    if (pet.trim && pet.id==="rare-42"){
        strand([[-23,24,1,5],[-19,42,5,13],[-28,52,2,11],[-23,63,-2,7],[-33,84,-5,.14]],.31);
        for (const sign of [-1,1]){
            strand([[-36,1,29,6],[-51,7,49,9],[-59,17,58,7],[-77,18,64,4],[-86,35,71,.16]],.611,sign);
        }
        return;
    }
    if(d.headStudy==="mole") {
        // Small tongues flare out of the cheek tufts above the digging arms.
        for(const sign of [-1,1]) {
            strand([[-29,2,38,6],[-50,4,61,9],[-58,16,68,8],[-82,27,64,.27]],.291,sign);
            strand([[-30,-9,33,6],[-50,-13,56,9],[-67,-8,67,6],[-91,7,63,.14]],.639,sign);
        }
        return;
    }
    if (element === "Earth") {
        if (!d.horns && !d.tine) {
            strand([[-30,21,0,6], [-38,46,0,13,10], [-45,55,0,11,9], [-59,72,0,.34]], .53, 1, true);
            for (const sign of [-1, 1]) {
                strand([[-22,21,7,7], [-27,38,15,10,8], [-29,47,18,8,6], [-37,57,23,.1]], .27, sign, true);
            }
        }
        for (const sign of [-1, 1]) {
            strand([[-38,3,31,8], [-53,10,49,13,11], [-66,18,59,9,8], [-83,35,67,.19]], .32, sign, true);
            strand([[-40,-5,34,6], [-56,0,48,10], [-74,2,54,7], [-95,13,61,.19]], .68, sign, true);
        }
        return;
    }

    if (element === "Lightning") {
        if (d.tine || d.halo || d.horns) return;
        if (pet.contour && pet.id==="rare-43") {
            // A sentry's standing hackles. Keep the tips above the ears.
            for (const sign of [-1,1]) {
                strand([[-24,19,10,7],[-28,41,14,10],[-35,59,19,8],
                    [-30,77,22,6],[-42,99,23,.09]],.29,sign);
                strand([[-36,6,29,9],[-56,23,46,13],[-73,41,53,9],[-87,69,62,.1]],.613,sign);
            }
            strand([[-12,16,0,8],[-12,33,0,13],[-20,44,0,9],[-15,62,0,.16]],.712);
            return;
        }
        if (pet.contour && pet.id==="rare-41") {
            // An asymmetric fork carries the stoat's stripe over the brow.
            strand([[-12,18,0,6],[-16,32,-3,11,13],[-30,43,3,12,10],
                [-48,46,14,9],[-59,55,19,6],[-63,78,17,.17]],.62);
            strand([[-27,29,4,6],[-38,43,1,8],[-51,56,-9,6],[-48,69,-11,.13]],.32);
            for (const sign of [-1,1]) {
                strand([[-35,3,35,8],[-58,9,50,12],[-73,17,63,8],[-89,18,68,5],
                    [-114,38,71,.17]],.419,sign);
            }
            return;
        }
        if (pet.trim && pet.id === "starter-lightning") {
            strand([[-7,14,0,5],[-16,31,0,9,13],[-31,42,-1,11,11],
                [-44,49,-4,8,9],[-52,57,-10,5],[-55,74,-19,.13]], .55);
            strand([[-14,19,4,5],[-23,34,9,8,8],[-35,42,14,6],[-51,48,20,.13]], .37);
            return;
        }
        if (pet.trim && pet.id === "starter-lightning-l") {
            // Bolt-shaped ridges fan back from the temples. Keep the
            // frontal blaze and the space between the ears visible.
            strand([[-5,14,0,6],[-18,34,0,10,13],[-35,45,-2,11,13],
                [-51,49,-6,9,10],[-60,59,-8,6,8],[-61,77,-9,.12]], .68);
            for (const sign of [-1,1]) {
                strand([[-17,17,7,7],[-26,32,8,9],[-42,39,12,8],
                    [-53,42,14,6],[-72,59,15,.18]], .33, sign);
                strand([[-45,3,30,9],[-56,11,45,14],[-71,17,52,13],[-86,16,61,11],
                    [-96,23,67,9],[-104,36,71,5],[-107,47,73,.17]], .57, sign);
            }
            return;
        }
        if (d.hoof) for (const sign of [-1,1]) {
            strand([[-24,20,11,7], [-26,46,16,8], [-33,62,19,6],
                [-26,79,24,4], [-36,96,26,.1]], .69, sign, true);
            strand([[-27,44,16,5], [-43,59,18,5], [-62,76,21,.17]], .322, sign, true);
        }
        strand([[-5,14,2,4], [-12,31,0,9,15], [-25,43,-6,12,14],
            [-27,55,-14,8,9], [-21,69,-17,.1]], .675);
        strand([[-12,23,-2,6], [-27,40,5,12,11], [-43,44,4,10],
            [-53,54,5,6], [-54,73,9,.15]], .381);
        if (!pup) strand([[-2,17,6,4], [-9,29,14,8], [-25,37,21,9],
            [-36,48,26,4], [-39,59,31,.16]], .46);
        for (const sign of [-1,1]) strand([[-39,4,34,7], [-54,13,46,10],
            [-69,18,54,6], [-78,17,57,9], [-94,45,62,.18]], .647, sign);
        return;
    }

    if (element === "Water") {
        if (pet.contour && d.otter) {
            const tide = pet.id === "rare-4";
            strand([[-7,14,0,5],[-15,29,0,9,15],[-33,41,0,10,16],[-59,43,0,8,14],
                [-76,tide?54:49,0,4],[-84,tide?73:58,0,.1]],.678);
            if (tide) for (const sign of [-1,1]) {
                strand([[-14,16,7,8],[-31,33,21,10],[-56,34,30,9],
                    [-78,28,39,7],[-91,34,43,4],[-98,47,38,.1]],.37,sign);
                strand([[-32,-4,37,8],[-58,-5,60,11],[-82,5,71,9],
                    [-104,1,83,7],[-128,14,94,.2]],.54,sign);
            }
            return;
        }
        if (pet.contour && pet.id==="rare-34") {
            for (const sign of [-1,1]) {
                strand([[-12,16,6,6],[-17,36,12,12,9],[-30,58,22,9,7],
                    [-33,83,24,.14]],.29,sign,true);
                strand([[-23,7,32,7],[-49,9,56,9,8],[-73,19,74,9],
                    [-82,39,81,.15]],.67,sign,true);
                strand([[-34,1,32,6],[-61,-6,51,10],[-96,-8,57,11,9],
                    [-122,2,59,8],[-151,2,51,5],[-170,-18,40,.18]],.518,sign);
            }
            return;
        }
        if (pet.contour && pet.id==="rare-30") {
            strand([[-13,19,0,7],[-27,35,0,12,18],[-46,42,0,9,13],
                [-65,40,0,6],[-77,49,0,.19]],.462);
            for(const sign of [-1,1]) {
                strand([[-36,6,26,8],[-52,3,50,11],[-73,9,57,8],
                    [-91,8,58,5],[-115,22,70,.19]],.673,sign);
            }
            return;
        }
        if(d.headStudy==="cub"||d.headStudy==="yearling"){
            const larger=d.headStudy==="yearling";
            strand([[-9,35,0,4],[-18,49,0,7,9],[-37,61,0,10,12],
                [-54,larger?72:73,0,7,9],[-66,larger?89:83,0,.16]],.58);
            if(larger) for(const sign of [-1,1]){
                strand([[-16,35,7,4],[-28,48,13,9],[-43,58,21,8],
                    [-62,69,25,5],[-79,79,29,.26]],.341,sign);
            }
            for (const sign of [-1,1]) {
                strand([[-23,6,37,6],[-48,-1,63,9,7],[-66,5,69,7],[-91,19,74,.14]],.434,sign);
                if(larger)strand([[-9,-6,42,7],[-31,-18,63,8],[-64,-21,74,8],[-82,-10,83,.1]],.711,sign);
            }
            return;
        }
        if (pet.trim && pet.id === "legendary-12") {
            // A clear space below the diadem leaves both cheek stripes
            // visible in profile. Its two longer tines follow the ear tips.
            strand([[-9,18,0,6],[-13,32,0,10,13],[-21,44,0,9,10],
                [-31,59,0,5,6],[-35,73,0,.2]], .62);
            for (const sign of [-1,1]) {
                strand([[-13,19,7,7],[-16,33,12,9],[-25,45,16,10],[-39,59,19,8],
                    [-46,74,20,5],[-49,88,19,.14]], .35, sign);
                strand([[-38,0,31,8],[-50,10,45,12],[-62,23,55,10],[-76,37,61,9],
                    [-94,45,65,6],[-103,65,69,.2]], .72, sign);
                strand([[-25,-2,34,6],[-49,0,47,12],[-68,3,59,11],
                    [-93,12,68,8],[-115,30,80,.17]], .29, sign);
                strand([[-29,-6,32,7],[-54,-14,50,10],[-81,-20,62,9],
                    [-93,-30,69,6],[-102,-53,75,.12]], .5, sign);
            }
            return;
        }
        if (!d.unicorn) {
            strand([[-7,16,0,4], [-14,36,0,11,15], [-32,54,-4,12,13],
                [-52,60,-6,9,10], [-67,55,-7,5], [-70,46,-7,.35]], .615);
            strand([[-25,28,8,9], [-36,46,14,11,10], [-52,54,16,6], [-69,49,17,.35]], .275);
        }
        for (const sign of [-1,1]) {
            strand([[-32,8,30,6], [-44,6,45,11,10], [-68,14,55,13,10],
                [-82,30,56,8], [-103,36,59,5], [-118,29,64,.28]], .23, sign);
            strand([[-28,2,31,8], [-49,-5,47,11,7], [-69,-4,54,9],
                [-94,8,61,5], [-104,23,59,.12]], .741, sign);
        }
        return;
    }

    if (element === "Fire") {
        if (high === 1) {
            strand([[-5,16,3,5], [-18,32,2,13,16], [-37,42,-3,12,13],
                [-47,56,-6,11], [-45,69,-8,7], [-51,84,-10,4], [-64,92,-7,.14]], .466);
            strand([[-1,17,5,2], [-8,32,9,7], [-20,43,17,8], [-24,62,21,6], [-36,72,19,.15]], .22);
        }
        for (const sign of [-1,1]) {
            strand([[-46,-8,31,8], [-74,-6,43,16,13], [-99,8,43,18,13],
                [-108,33,45,12], [-104,54,40,8], [-113,71,33,.25]], .674, sign);
            if (!pup) strand([[-54,-12,31,9], [-78,-23,42,11,12], [-103,-17,50,14],
                [-126,-3,43,9], [-136,20,46,5], [-151,30,48,.3]], .42, sign);
            strand([[-21,2,25,5], [-38,5,40,11], [-61,11,53,10], [-72,26,58,7],
                [-89,39,59,.26]], .27, sign);
        }
        return;
    }

    if (!d.tine && !d.horns) strand([[-4,21,3,3], [-21,36,7,11,14], [-40,47,3,9,11],
        [-61,50,-5,7], [-79,45,-11,4], [-93,50,-17,.15]], .341);
    for (const sign of [-1,1]) {
        strand([[-35,8,31,9], [-56,16,44,10], [-79,27,46,11], [-109,23,51,8],
            [-128,20,56,6], [-148,24,61,3], [-160,45,63,.16]], .43, sign);
        strand([[-42,-2,29,9], [-65,1,43,8], [-85,9,48,9], [-120,3,51,6],
            [-129,6,55,3], [-145,21,61,.28]], .671, sign);
    }
}
