// What each field-art way looks like shut and open. A painting shows only one of the two states,
// so a way lists pieces for the other one. Drawing a piece for the painted state doubles the obstacle.
import type {FrontierElement} from '../../../../shared/first-pact-frontier';
import type {JourneyArea,JourneySite,Tile} from '../../../../shared/first-pact-journey-world';

/** Art, then its box in tiles on the plate's own mapping. A number is a cell of the shared sheet. */
export type WayPiece=readonly [art:string|number,x:number,y:number,w:number,h:number];
type Pieces=readonly WayPiece[];
export type WayLook={
    closed?:Pieces; opened?:Pieces;
    /** The end in the other area, for a way that leaves this one. */
    far?:{closed?:Pieces;opened?:Pieces;dir:Tile};
    /** From the threshold into the way. Only a way that leaves the area needs it. */
    dir?:Tile;
    /** How a closed piece goes. The default is 'fade'. A patch carries the ground around it, so it may only fade. */
    leave?:'blow'|'fade';
    /** The walker is out of sight between the two mouths. */
    through?:true;
};
/** Loose light and water, one row of four cells: a flame, a lamplit passage, sea spray, and an empty one. */
export const WAY_SHEET='/first-pact-plates/way-lights.avif';
const FLAME=0,PASSAGE=1,SPRAY=2;
/** One crop of one plate, repainted in its other state. The ground around it is the plate's own. */
const patch=(name:string)=>`/first-pact-plates/way-${name}.avif`;
const north:Tile=[0,-1],south:Tile=[0,1],east:Tile=[1,0],west:Tile=[-1,0];

/** Keyed by frontierLinkId, the key an opened way is saved under. */
export const WAYS:Record<string,WayLook|undefined>={
    'the-backwater:7,36>the-backwater':{opened:[[patch('weed-planks'),7.39,35.407,4.203,2.188]]},
    'bellfoot-sump:29,11>bellfoot-pit':{closed:[[patch('stair-head'),27.889,8.407,3.108,3.283]],dir:north,far:{dir:north}},
    'tideline:36,10>tideline':{opened:[[patch('rip-bar'),35.791,8.452,6.593,4.09]]},
    'charcoal-track:5,56>charcoal-track':{opened:[[patch('bramble'),2.904,52.694,5.108,3.391]]},
    'lampblack-den:13,14>lampblack-den':{opened:[[patch('hall-lamps'),12.303,13.293,4.392,3.001]]},
    'lampblack-deep:18,10>lampblack-deep':{opened:[[PASSAGE,17.5,7.5,1.9,2.6]],through:true},
    'owl-vaults:18,18>owl-vaults':{closed:[[patch('bricked-bay'),16.696,15.404,3.609,3.306]],through:true},
    'root-stair:11,3>root-stair-high':{closed:[[patch('cloud-cut'),8.435,-.393,6.314,4.538]],dir:north,
        far:{closed:[[patch('cloud-top'),9.169,50.162,6.659,5.85]],dir:south}},
    'lock-ladder:34,11>lock-ladder':{opened:[[patch('lock-gate'),27.999,10.861,7.827,6.851]]},
    'lock-ladder:63,6>lock-ladder':{opened:[[patch('lift-bridge'),62.198,.999,4.196,6.393]]},
    'reed-maze:13,31>reed-maze':{opened:[[patch('reed-cut'),11.555,27.844,3.668,4.312]]},
    'reed-maze:25,28>glasswater-grotto':{closed:[[patch('fall-sheet'),24.292,22.199,4.535,6.556]],dir:north,far:{dir:west}},
    'wheel-pit-sump:3,15>wheel-pit':{opened:[[patch('hoist-low'),2.608,11.195,2.696,4.307]],dir:north,
        far:{opened:[[patch('hoist-high'),7.197,.101,2.913,4.096]],dir:north}},
    'spoil-road:22,30>spoil-road':{closed:[[patch('spoil-ramp'),20.793,27.597,3.5,3.304]]},
    // The brazier is lit first, then both mouths of the kiln show its light.
    'kiln-line:36,10>kiln-line':{opened:[[FLAME,35.6,6.7,1.2,1.4],[PASSAGE,36.76,9.12,.57,1.3],[PASSAGE,40.2,9.15,.52,1.25]],through:true},
    'kiln-line:33,5>kiln-line':{opened:[[patch('firing-door'),32.185,3.434,1.761,1.593],[FLAME,33.8,3.6,.9,1.1]]},
    'kiln-line:50,21>underlode':{closed:[[patch('clay-adit'),49.009,18.007,3,3.294]],dir:north,
        far:{closed:[[patch('clay-back'),43.2,8.49,4.61,5.021]],dir:east}},
    'deep-wet-cut:25,8>deep-wet-cut':{opened:[[patch('wet-heading'),25.403,6.896,4.088,2.897]]},
    'knockers-gallery:33,11>knockers-rest':{closed:[[patch('walled-shaft'),30.726,7.276,5.347,5.78]],dir:north,far:{dir:north}},
    'breakwater:35,13>breakwater':{closed:[[SPRAY,33.6,13.7,4,2.6]],leave:'blow'},
    'outer-light:23,9>under-light':{opened:[[patch('storm-door'),22.404,6.608,2.09,2.202]],dir:north,far:{dir:north}},
    'wrack-flats:30,9>wrack-flats':{opened:[[patch('gut-bar'),25.607,8.108,4.783,2.99]]},
    'chainlocker:20,17>chainlocker':{opened:[[patch('flood-cut'),18.5,17.6,2.696,2.893]]},
    'cornice-walk:16,46>cornice-walk':{closed:[[patch('kite-low'),14.989,41.38,6.435,7.196]]},
    'cornice-walk:14,31>cornice-walk':{closed:[[patch('kite-stand'),10.989,26.575,4.652,6.565]]},
    'cornice-walk:17,12>cornice-walk':{closed:[[patch('kite-keepers'),16.076,7.706,7.826,4.913]]},
    // The two frozen ways also light a brazier the painting shows cold.
    'ice-stair-foot:12,14>ice-stair-foot':{closed:[[patch('ice-curtain'),10.608,11.598,3.588,2.893]],opened:[[FLAME,12.95,12.6,1.15,1.2]],through:true},
    'weir-vault:31,17>weir-vault-deep':{closed:[[patch('ice-stair'),29.502,16.904,3.696,4.197]],
        opened:[[FLAME,28.75,15.2,1.35,1.3],[FLAME,32.8,15.2,1.35,1.3]],dir:south,far:{dir:north}},
    'fold-track:26,17>fold-track':{closed:[[patch('snow-slide'),24.185,16.985,4.326,5.039]]},
    'the-long-stair:22,29>the-long-stair':{opened:[[patch('side-flight'),21.301,25.403,2.201,3.691]]},
    'undercourt-stores:21,13>undercourt-stores':{opened:[[PASSAGE,20.6,10.9,1.3,2.1]],through:true},
    'undercourt-rows:18,14>undercourt-rows':{closed:[[patch('pen-arch'),17.5,13.989,2.305,2.609]]},
    'undercourt-count:28,17>undercourt-count':{opened:[[patch('winch-door'),27.651,14.351,1.782,2.942]],through:true},
    'the-unfenced:14,15>the-unfenced':{closed:[[patch('race'),10.673,14.855,8.044,4.888]]},
    'floodbell-road:74,20>floodbell-road':{opened:[[patch('mill-race'),72.094,20.558,4.848,3.192]]},
    'lanternwood-road:20,40>lanternwood-road':{opened:[[patch('bramble-bank'),17.297,36.106,7.109,3.894]]},
    'reedglass-road:30,6>reedglass-road':{opened:[[patch('road-lock'),25.5,4.692,5.6,3.808]]},
    'embervault-road:73,8>embervault-road':{opened:[[patch('gallery'),71.998,4.308,7.396,4.846]]},
    'saltwake-road:70,19>saltwake-road':{opened:[[patch('harbour-race'),66.609,19.359,6.604,3.304]]},
    'skyweir-road:19,14>skyweir-road':{opened:[[patch('fogged-gap'),16.203,9.594,6.191,5.009]]},
};

/** Clearing scene times in ms from the server's reply. `still` is the whole scene under Reduce Motion. */
export const WAY_BEATS={step:450,cry:450,art:650,swap:1000,swapped:1350,artEnd:1500,back:1700,end:2100,still:900};
export type WayScene={key:string;site:JourneySite;species:string;element:FrontierElement;start:number;swapped?:true;heard?:true};

const none:Pieces=[];
/** The way as seen from this site's side: its pieces, and the direction that walks into it. */
export function wayLook(area:string,site:JourneySite):{closed:Pieces;opened:Pieces;dir:Tile;through:boolean;leave:'blow'|'fade'}|undefined{
    const look=site.obstacle&&site.key?WAYS[site.key]:undefined;
    if(!look||!site.target)return;
    const same=site.target.area===area,end=same||site.key!.startsWith(area+':')?look:look.far;
    const dir:Tile|undefined=same?[Math.sign(site.target.x-site.tile[0]),Math.sign(site.target.y-site.tile[1])]:end?.dir;
    if(!end||!dir)return;
    return {closed:end.closed??none,opened:end.opened??none,dir,through:!!look.through,leave:look.leave??'fade'};
}
/** How far a way has turned from shut (0) to open (1). */
export function waySwap(open:boolean,scene:WayScene|undefined,key:string,now:number,still:boolean){
    if(!open)return 0;
    if(still||scene?.key!==key)return 1;
    return Math.min(1,Math.max(0,(now-scene.start-WAY_BEATS.swap)/(WAY_BEATS.swapped-WAY_BEATS.swap)));
}
/** One site for each way, so a way with both ends in this area is drawn once. */
export function areaWays(area:JourneyArea):JourneySite[]{
    const seen=new Set<string>();
    return area.sites.filter(site=>{
        if(!site.key||seen.has(site.key)||!wayLook(area.id,site))return false;
        seen.add(site.key);
        return true;
    });
}
/** The way that joins these two tiles of one area, in either direction. */
export function wayCrossing(area:JourneyArea,from:Tile,to:Tile):JourneySite|undefined{
    return area.sites.find(site=>site.obstacle&&site.target?.area===area.id
        &&site.tile[0]===from[0]&&site.tile[1]===from[1]&&site.target.x===to[0]&&site.target.y===to[1]);
}
/**
 * Whether every painting this area's ways use has loaded or failed. Until then the plate would show
 * the wrong state for a moment. A failed one counts as ready: it draws nothing and the plate still shows.
 */
export function waysReady(area:JourneyArea,holds:(art:string)=>boolean,art:(key:string)=>unknown){
    const keys=new Set(areaWays(area).flatMap(site=>{
        const {closed,opened}=wayLook(area.id,site)!;
        return [...closed,...opened].map(([piece])=>typeof piece==='number'?WAY_SHEET:piece);
    }));
    // Ask for all of them before judging, so they load side by side.
    return [...keys].map(key=>!!art(key)||!holds(key)).every(Boolean);
}
