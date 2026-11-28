import type { JourneySite, Tile } from './first-pact-journey-world.js';

// A fork stays on the existing road map. Its far threshold leads into a larger
// outdoor space. Every pair of mouths is on the same side of the road handler.
export type RoadWalk = {
    id: string; name: string; fork: Tile[]; threshold: Tile; cue: JourneySite;
    width: number; height: number; entrance: Tile; paths: Tile[][];
    sites: JourneySite[];
    onward?: { area: string; tile: Tile; arrival: Tile; out: string; back: string };
};

export const ROAD_WALKS: Record<string,RoadWalk> = {
    floodbell: {
        id:'ropewalk', name:'The Ropewalk', fork:[[91,54],[91,60],[101,60],[101,68]], threshold:[97,60],
        cue:{id:'twine',kind:'person',name:'Twine seller',tile:[90,61],paint:[89,61],approach:[90,61],text:'“Mind the loose end by your foot. It runs down that track. My sister’s twisting a ferry rope.”'},
        width:52,height:26,entrance:[2,15],paths:[[[2,15],[13,15],[13,11],[42,11],[42,18],[47,18]],[[7,15],[7,20],[35,20],[35,11]],[[13,11],[10,11],[10,10]]],
        sites:[{id:'spinner',kind:'person',name:'Rope spinner',tile:[13,10],text:'“See my rope twitch? Follow it down to the winch. Little thief’s at it again.”',after:'“Take the east end down to the Letter Steps. Fen wants to see where her new line came from.”'},
            {id:'tester',kind:'person',name:'Old ferryman',tile:[37,12],text:'“Here, pull this strand. Now try all three together.” He grins when you have to put your foot against the post.'}],
        onward:{area:'letter-steps',tile:[47,18],arrival:[10,7],out:'Follow the rope down to the Letter Steps',back:'Follow the line to the Ropewalk'},
    },
    lanternwood: {
        id:'moth-orchard',name:'Moth Orchard',fork:[[14,10],[14,18],[8,18],[8,29],[19,29]],threshold:[8,23],
        cue:{id:'lamp-boy',kind:'person',name:'Orchard boy',tile:[15,8],paint:[15,7],approach:[15,8],text:'“Take the left fork by the hanging lamp. Gran keeps pears in the shed at the bottom of the orchard. She’ll cut you one.”'},
        width:39,height:35,entrance:[19,2],paths:[[[19,2],[19,8],[7,8],[7,24],[18,24],[18,29],[28,29]],[[19,8],[30,8],[30,18],[18,18],[18,24]],[[7,15],[19,15],[19,8]]],
        sites:[{id:'fruit',kind:'person',name:'Pear grower',tile:[29,17],text:'She cuts you half a pear. “Look left along this row. When the hawk looks up, you look up too.”',after:'“Siv left me a hot cake on the gate. Go west at the last row. Take a friend. That latch sticks.”'},
            {id:'bunk',kind:'refuge',name:'Picking shed porch',tile:[28,29],text:'There’s a peg for your bowl under the eaves. The pickers have left the front door open.'}],
    },
    reedglass: {
        id:'fry-pools',name:'The Fry Pools',fork:[[92,51],[92,41],[100,41],[100,34],[116,34],[116,51]],threshold:[106,34],
        cue:{id:'pail',kind:'person',name:'Child with a pail',tile:[94,46],paint:[94,45],approach:[94,46],text:'“Don’t splash. Come up the bank and I’ll show you what’s in it.”'},
        width:44,height:28,entrance:[1,23],paths:[],
        sites:[{id:'fingerlings',kind:'person',name:'Pool tender',tile:[8,7],text:'“Cross the bridge and follow the far bank south. See that shell? Wait till it moves. The fry go with it.”',after:'“They went through this morning. Look below the little gate. You can see them all facing upstream.”'},
            {id:'turtle',kind:'animal',name:'Turtle in the shallows',tile:[33,20],text:'A Stone Turtle lifts its chin. Tiny fish slip out of the shade underneath.'}],
        onward:{area:'rag-mill',tile:[42,7],arrival:[5,11],out:'Take the headrace to the rag mill',back:'Walk upstream to the fry pools'},
    },
    embervault: {
        id:'tile-yard',name:'The Tile Kiln',fork:[[6,31],[6,40],[13,40],[13,45],[29,45],[29,31]],threshold:[19,45],
        cue:{id:'tile-cart',kind:'person',name:'Tile carrier',tile:[7,29],paint:[7,28],approach:[7,29],text:'“Dad’s down the cart track, by the drying racks. He taps each tile before he stacks it. You can hear him from here.”',after:'“Long shift? The watch hut has a spare bunk. Go past the drying racks and take the door on the right.”'},
        width:38,height:31,entrance:[3,14],paths:[[[3,14],[11,14],[11,7],[25,7],[25,20],[31,20]],[[11,14],[11,24],[21,24],[21,16],[25,16]]],
        sites:[{id:'potter',kind:'person',name:'Tile maker',tile:[25,8],text:'“Come round the south side of the racks. I left a cracked tile there. The fox likes it warm.”',after:'“The shaft crew wants those tiles for the lunch shed. The hoist is down past the drying racks. Could you lower the last load?”'},
            {id:'kiln-bed',kind:'refuge',name:'Watch hut porch',tile:[31,20],text:'A bowl hangs from a peg under the porch roof. Through the door you can see the spare bunk.'}],
    },
    saltwake: {
        id:'salt-pans',name:'The Salt Pans',fork:[[97,58],[97,68],[106,68],[106,78],[119,78],[119,58]],threshold:[111,78],
        cue:{id:'salt-apron',kind:'person',name:'Salt raker',tile:[98,62],paint:[99,62],approach:[98,62],text:'“See the white bed? That’s the one I’m raking today. Walk on the bank if you want a look. Shoes on, though. That crust cuts.”'},
        width:48,height:32,entrance:[3,15],paths:[[[3,15],[11,15],[11,8],[34,8],[34,23],[43,23]],[[11,15],[11,23],[34,23]],[[22,8],[22,23]]],
        sites:[{id:'basket',kind:'person',name:'Basket weaver',tile:[33,9],text:'“Walk down the middle bank. If the heron drops its feather, leave it there. Watch what comes up.”'},
            {id:'heron',kind:'animal',name:'Reed Heron',tile:[23,20],text:'The heron takes one careful step, then another. It comes up with a shrimp and swallows it whole.'}],
        onward:{area:'rescue-skiff',tile:[43,23],arrival:[10,4],out:'Board the rescue skiff at the outer berth',back:'Take the skiff to the salt pans'},
    },
    skyweir: {
        id:'signal-notch',name:'Signal Notch',fork:[[122,47],[122,61],[131,61],[131,67],[148,67],[148,47]],threshold:[138,67],
        cue:{id:'flag-runner',kind:'person',name:'Flag runner',tile:[121,51],paint:[120,51],approach:[121,51],text:'“Got a minute? My sister’s watching the far ridge. Come down to the notch and wave. She’ll see you.”'},
        width:46,height:28,entrance:[1,25],paths:[],
        sites:[{id:'flag',kind:'person',name:'Flag keeper',tile:[36,7],text:'“The white flag’s for my nephew. That other white thing down the slope? Wait for the ears.”',after:'“Try the lower post too. The last driver can’t see round the bend.”',returnLine:['notch-cart','“Did you see him climb up? I bet he asks for the reins before they’ve even got the brake on.”']},
            {id:'observer',kind:'person',name:'Retired scout',tile:[39,21],text:'“I can see the ice from here. The keeper up top can see who’s coming.”',after:'“Blue means come through. Give it a pull when you can see the whole bend.”',returnLine:['notch-cart','“That was the last wheel. Come on up. We can take the steps to the yard.”']}],
        onward:{area:'cart-yard',tile:[40,7],arrival:[14,7],out:'Steps to the cart yard',back:'Climb to Signal Notch'},
    },
};
