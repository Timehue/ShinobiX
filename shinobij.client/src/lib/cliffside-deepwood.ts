import { cliffsideBorders } from './cliffside-border';
import { woodlandPlant as plant } from './deepwood-scenery';
import type { DistrictPainting } from './painted-districts';

const coast = '/sector-map/cliffside-deepwood/';

// North to south, each pair is the local latitude and eastern extent of the painted sea.
const shore: readonly [number, number][] = [
    [-14,4.8], [-11,4.3], [-8,3.5], [-6,2], [-5,.25], [-3.7,-.5],
    [-2.5,-2.17], [-1.5,-3.21], [.5,-4.25], [3.5,-4.34], [10.5,-4.3],
    [13.5,-4.25], [14.5,-3.37], [15.5,-3.25], [16.5,-2.26], [18,-.8],
    [20,.3], [22.5,.8], [25,-2.2], [28,-6.1],
];

function offshore(x: number, y: number) {
    if (x < -14 || x > 5.05 || y < -14 || y > 28) return false;
    for (let i = 1; i < shore.length; i++) {
        const [nextY, nextX] = shore[i]!;
        if (y > nextY) continue;
        const [priorY, priorX] = shore[i-1]!;
        const fraction = (y - priorY) / (nextY - priorY);
        return x <= priorX + fraction * (nextX - priorX) + .25;
    }
    return false;
}

export const cliffsideDeepwood: DistrictPainting = {
    sector:10, rect:[-14,-14,30,42], shadowRect:[-8,-5,24,23],
    nativeRimRect:[-12,-5,28,23],
    paintedRimAt:offshore,
    ground:coast+'headland-ground.avif?v=f90ad930',
    shadows:coast+'headland-shadows.webp?v=e6859b81',
    borders:cliffsideBorders,
    scenery:[
        {source:coast+'cliff-lookout-v1.webp?v=077fc27d',x:3.40,y:3.72,width:1.98,height:1.91,anchorX:.69,anchorY:.93},
        {source:coast+'wayside-cairn-v1.webp?v=3b613f5e',x:4.47,y:6.56,width:.85,height:.70,anchorX:.50,anchorY:.94},
        // Above the lookout, crowns overlap the shoreward slope. Their trunks stop at the break in the rock.
        plant('grove-cedar',1.79,-.52,3.70),
        plant('cedar',3.71,.64,3.51),
        plant('lean-cedar',1.29,.86,3.23),
        plant('pillar-cedar',.92,3.28,3.30),
        // A sheltered northern stand frames the exposed iron face on its west side.
        plant('storm-cedar',7.82,1.27,3.07),
        plant('grove-cedar',9.32,1.71,3.36),
        plant('lean-cedar',8.48,2.62,3.55),
        plant('pillar-cedar',11.59,-.39,3.66),
        plant('cedar-sapling',11.86,.69,1.47),
        // The land narrows to a wooded point with the low cairn on its bare tip.
        plant('lean-cedar',1.62,4.31,2.46),
        plant('pillar-cedar',3.60,7.74,3.07),
        plant('storm-cedar',1.89,8.70,2.57),
        plant('huckleberry',1.92,8.60,.57),
        plant('grove-cedar',3.69,11.83,3.39),
        plant('cedar-sapling',3.86,12.69,1.78),
        // Two irregular stands flank the southern way down. The rift and the road remain visible between them.
        plant('pillar-cedar',7.23,11.40,3.24),
        plant('cedar-sapling',7.77,12.45,1.63),
        plant('dome-cedar',11.45,12.52,3.50),
        plant('lean-cedar',12.68,11.58,3.39),
    ],
};
