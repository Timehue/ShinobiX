import { headlandBorders } from './headland-borders';
import { woodlandPlant as plant } from './deepwood-scenery';
import type { DistrictPainting } from './painted-districts';

const headland = '/sector-map/headland-woods/';

export const headlandWoods: DistrictPainting = {
    sector:13, rect:[-5,-6,30,24], shadowRect:[-5,-5,22,22],
    ground:headland+'spur-ground.avif?v=63dd480b',
    shadows:headland+'spur-shadows.webp?v=1d22af97',
    borders:headlandBorders,
    scenery:[
        {source:headland+'headland-patrol-post-v1.webp?v=14726e7c',x:4.38,y:2.73,width:2.63,height:2.22,anchorX:.563,anchorY:.952},
        {source:headland+'wayside-shrine-v1.webp?v=a037f7de',x:6.25,y:9.49,width:.82,height:1.06,anchorX:.51,anchorY:.94},
        // The west windbreak leaves the lookout deck and the entrance visible from the road.
        plant('grove-cedar',.57,.61,2.96),
        plant('pillar-cedar',1.52,1.87,3.15),
        plant('cedar-sapling',3.83,.47,1.42),
        plant('cedar',1.26,3.62,2.68),
        plant('huckleberry',1.81,4.11,.62),
        // The wind has stunted the trees on the shoulders. The crown of the projecting spur stays bare.
        plant('lean-cedar',9.33,.56,2.68),
        plant('grove-cedar',11.41,1.72,2.14),
        plant('storm-cedar',11.25,11.49,2.17),
        // The southern way skirts two disconnected stands, with room to pause beside the shrine.
        plant('cedar-sapling',3.08,8.38,1.78),
        plant('dome-cedar',2.86,9.58,2.46),
        plant('cedar-sapling',3.71,10.71,1.54),
        plant('storm-cedar',7.73,7.62,2.94),
        plant('lean-cedar',8.41,9.19,2.49),
        plant('huckleberry',7.76,9.76,.61),
    ],
};
