// World extents of the fitted paintings. The playable floor, fixtures and people
// keep using the same site tiles and server positions.
export const paintedRooms:Record<string,{art:string;top:number;height:number;left?:number;width?:number;overlay?:[art:string,left:number,top:number,width:number,height:number,restored:boolean];peg?:[number,number];fixtures?:Record<string,string|null>}|undefined>={
    'rag-mill':{art:'rag-mill-vat-house',left:-1,top:-6,width:28,height:22,fixtures:{vat:null,sluice:null,hoist:null}},
    'tournament-lobby':{art:'court-register-hall',left:-1,top:-5,width:16,height:18,fixtures:{desk:null,lantern:null}},
    'sheet-loft':{art:'sheet-loft-room',left:0,top:-5,width:26,height:22,fixtures:{desk:null,hoist:null,mail:null}},
    'kiln-hut':{art:'kiln-night-watch',left:-2,top:-5,width:17,height:16,peg:[9.34,-.63],fixtures:{bed:null}},
    'picking-shed':{art:'orchard-picker-bunk',left:-2,top:-5,width:17,height:16,peg:[4.42,.29],fixtures:{bed:null}},
    'siv-kitchen':{art:'siv-pear-kitchen',left:-1,top:-5,width:16,height:16,fixtures:{desk:'siv-pear-table'}},
    'saltwake-shrine':{art:'saltwake-pilot-station',left:-3,top:-4,width:24,height:25,overlay:['saltwake-rescue-berth',12,-4,9,16,true]},
    'reedglass-shrine':{art:'reedglass-sluice-house',left:-3,top:-4,width:24,height:25,overlay:['reedglass-inspection-deck',12,0,7,11,true]},
    'lanternwood-shrine':{art:'lanternwood-lamp-gallery',left:-3,top:-4,width:24,height:25,overlay:['lanternwood-west-shutter',0,0,6,8,false]},
    'skyweir-shrine':{art:'skyweir-weather-hall',left:-3,top:-4,width:24,height:25},
    'embervault-shrine':{art:'embervault-rescue-gallery',left:-3,top:-4,width:24,height:25},
    'floodbell-rest':{art:'lowbank-infirmary',fixtures:{'bowl-table':'lowbank-punt-bowls'},top:-3.1,height:13.7},
    'lanternwood-rest':{art:'wickbridge-lamp-ward',fixtures:{cabinet:'wickbridge-wick-chest'},top:-5.91,height:16.58},
    'reedglass-rest':{art:'two-wells-wash-house',top:-3.69,height:13.29},
    'embervault-rest':{art:'chalkstep-rescue-ward',top:-2.38,height:11.78},
    'saltwake-rest':{art:'salt-quay-dry-berth',top:-3.29,height:12.62},
    'skyweir-rest':{art:'north-sill-stove-room',top:-3.97,height:14.27},
    home:{art:'slipway-family-room',top:-4.55,height:15.5},
};
