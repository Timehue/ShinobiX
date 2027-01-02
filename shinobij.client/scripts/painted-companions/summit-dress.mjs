export const valleyTiles = [
    "ocher facets","ice panes","rime locks","slate facets",
    "heartwood","oak bark","moss bark","gold grain",
    "canopy","sun leaf","pine leaf","moss leaves",
    "azure fleece","azure tufts","umber weave","shale web",
];

// Cut the crown, sleeves and scarves to the body of each sculpture.
// The eye marks stay in the coordinate space of the original painting.
export const summitDress = {
    "legendary-28":{
        eye:[184,179,130],skin:"slate facets",shade:"gravepeak",edge:"granite",
        scarf:"indigo",wing:"shale web",nail:"chalk",spar:["stained leather","pattern steel"], shoulder:["gilt","blue steel","pattern steel"],
        extras:["shale web","chalk","blue fold","pattern steel","blue steel","gilt","stained leather","topaz"],
    },
    "mythic-8":{
        eye:[184,240,140],skin:"azure fleece",shade:"azure tufts",edge:"sun crystal",
        band:"indigo",plate:true,scarf:"ruby",shoulder:["gilt","ochre brocade","lacquer red"],
        extras:["pale fold","chalk","ruby","umber weave","gilt","thunder crest","ochre brocade","lacquer red","navy braid"],
    },
    "legendary-27":{
        eye:[313,313,195], skin:"temple stone", shade:"warm sandstone", edge:"ocher facets",
        band:"indigo", plate:true, scarf:"ruby",emblem:"sun coin",
        shoulder:["gilt","summit scroll","pattern steel"],belt:["gilt","navy braid","sun coin"],
        bracer:["gilt","navy braid"],extras:["summit scroll","sun coin","blue steel","pattern steel","gilt","navy braid"],
    },
    "mythic-2":{
        eye:[182,167,119], skin:"ice panes", shade:"arctic horn", edge:"rime locks",
        shoulder:["quicksilver","blue steel","ice panes"], belt:["quicksilver","wave scroll","sky crystal"],
        bracer:["quicksilver","blue steel"], extras:["silver throat","quicksilver","blue steel","sky crystal","wave scroll"],
    },
    "legendary-29":{
        eye:[181,236,120],skin:"heartwood", shade:"oak bark", edge:"gold grain",
        band:"cobalt", mask:true, scarf:"cobalt", bracer:["gold grain","navy braid"],
        extras:["canopy","sun leaf","pine leaf","navy fold","navy braid","gilt","sun coin"],
    },
    "mythic-9":{
        eye:[182,153,129],skin:"moss bark", shade:"oak bark", edge:"heartwood",
        belt:["gold grain","oak bark","sun coin"],bracer:["gold grain","heartwood"],
        extras:["gold grain","moss leaves","canopy","sun coin"],
    },
};
