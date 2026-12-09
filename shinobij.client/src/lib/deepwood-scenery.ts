import type { Scenery } from './painted-districts';
import { heartwoodPropAnchors } from './heartwood-prop-anchors';
import { heartwoodKit } from './heartwood-trial-assets';

const aspect={
    cedar:174/253, 'lean-cedar':204/253, 'grove-cedar':242/213, 'dome-cedar':274/235,
    'storm-cedar':274/263, 'pillar-cedar':226/274, 'cedar-sapling':135/156,
    'wood-ferns':178/155, huckleberry:178/123,
} as const;

/** Place one forest-kit painting by its root collar, with height in world cells. */
export function woodlandPlant(kind:keyof typeof aspect,x:number,y:number,height:number):Scenery {
    const [anchorX,anchorY]=heartwoodPropAnchors[kind];
    return {source:heartwoodKit+kind+'.webp?v=5',x,y,width:height*aspect[kind],height,anchorX,anchorY};
}
