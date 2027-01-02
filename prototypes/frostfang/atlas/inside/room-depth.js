// Coordinates on the 600 × 600 room plane. Each row supplies the working
// edge of the desk, the clear line past the front and the clerk's seat.
// Keep the chart, till and kettle visible next to the working hand.
const counters={
  'town-hall':[[180,289,301],[168,288,362],[194,298,301],[168,277,296]],
  'clan-hall':[[164,266,297],[186,274,263],[198,279,295],[169,266,306]],
  'mission-hall':[[150,247,288],[179,274,325],[180,270,294],[190,272,311]],
  'card-hall':[[154,283,307],[153,285,295],[148,282,298],[150,284,301]],
  'council-hall':[[167,293,302]],'shinobi-outpost':[[199,289,310]],
  'world-boss-clearing':[[178,274,300]],'grand-marketplace':[[175,276,279]],
  shop:[[174,287,295],[156,279,298],[139,249,269],[201,301,315]],
  bank:[[209,325,276],[178,278,305],[210,299,294],[209,305,300]],
  tavern:[[158,269,303],[155,264,319],[179,266,308],[163,262,301]],
  cafeteria:[[169,286,282],[172,298,311],[172,290,302],[159,289,310]]
}
// Used by the asset catalog to select the matching waist or boot anchor.
export const hasCounter=id=>Boolean(counters[id])
const hearths={
  'town-hall':[[[123,166],[485,166]],[],[],[]],
  'clan-hall':[[[103,202]],[],[],[]],
  cafeteria:[[[62,279]],[],[[82,283]],[]],
  tavern:[[[111,232]],[],[],[]],home:[[[86,249]],[],[],[]],
  'battle-arena':[[[72,482],[531,482]],[],[],[]],
  crafter:[[[301,151],[193,185],[414,185]]],
  'relic-dungeons':[[[176,193],[428,193]]]
}
const lamps={
  'town-hall':[[[178,205],[427,205]],[[91,42],[216,177],[508,41]],[[160,213],[454,212]],[[199,184],[412,183]]],
  'mission-hall':[[[141,79],[465,82],[208,168]],[[131,106],[478,106],[366,189]],[[137,77],[479,77],[175,179]],[[146,70],[476,70],[210,175]]],
  cafeteria:[[[70,68],[523,67],[169,166],[482,166]],[[108,74],[493,75],[166,161],[464,161]],[[103,77],[497,78],[171,169],[473,168]],[[97,63],[521,64],[196,159],[445,163]]],
  shop:[[[72,64],[524,63],[164,178],[421,177]],[[70,63],[524,63],[151,162]],[[100,79],[490,79],[316,136]],[[125,116],[507,116],[185,196],[447,198]]],
  bank:[[[102,96],[503,96],[164,202],[438,201]],[[156,65],[445,64],[180,189],[421,189]],[[90,99],[506,100],[399,203]],[[172,88],[434,88],[130,179],[473,182]]],
  'jutsu-training':[[[101,86],[502,85],[300,111]]],
  'story-hall':[[[96,60],[498,60],[211,166],[412,166]]],
  'stat-training':[[[155,61],[448,61]]],
  'clan-hall':[[[186,167],[429,169]],[[201,186],[400,185]],[[187,195],[405,195]],[[163,196],[434,195]]],
  'card-hall':[[[75,60],[522,61],[165,162],[435,162]]],
  hospital:[[[188,75],[442,77]]],
  home:[[[75,63],[521,62],[175,153],[437,153]]],
  tavern:[[[75,65],[522,64],[196,147],[472,149]],[[87,152],[427,149],[49,290],[565,310]],[[193,56],[425,85],[181,168],[420,169]],[[171,161],[431,162]]],
  'arena-district':[[[86,69],[516,68]]],
  'grand-marketplace':[[[70,73],[522,70]]],
  'hall-of-legends':[[[223,182],[377,182]]],
  'pet-colosseum':[[[81,47],[521,47],[241,32],[358,31]]],
  'council-hall':[[[149,179],[451,179],[414,153]]],
  'awakening-stone':[[[151,167],[450,167],[302,161]]],
  'celestial-tower':[[[82,53],[513,53],[300,91]]],
  'ancient-archives':[[[171,150],[434,150]]],
  'world-boss-clearing':[[[85,109],[516,109]]],
  'relic-dungeons':[[[67,75],[537,75],[300,118]]],
  'shinobi-outpost':[[[134,64],[468,64],[214,188]]]
}
const clearance={
  // Left and right limits while passing the side cabinets, then the
  // lower edge of those cabinets. Desks have a separate walk boundary.
  'town-hall':[92,505,413],'clan-hall':[124,478,465],
  'mission-hall':[132,471,429],'card-hall':[132,469,460],
  shop:[127,469,457],tavern:[147,453,409],cafeteria:[150,449,439],
  bank:[110,486,421],home:[106,483,429],hospital:[104,487,398],
  'jutsu-training':[104,496,413],'stat-training':[121,481,408],
  'story-hall':[140,459,445],'battle-arena':[104,495,404],
  'grand-marketplace':[148,457,520],'world-boss-clearing':[127,472,376],
  'shinobi-outpost':[132,462,446],'hall-of-legends':[106,494,395],
  'celestial-tower':[165,435,349],'ancient-archives':[119,481,399],
  crafter:[131,478,464],'relic-dungeons':[98,498,420]
}
const wall={
  hospital:247,'jutsu-training':210,'stat-training':222,'story-hall':266,home:258,
  'battle-arena':209,'arena-district':225,'pet-colosseum':216,
  'ancient-archives':261,'celestial-tower':269,'awakening-stone':252,
  'hall-of-legends':277,'relic-dungeons':264,crafter:278
}
const mat={
  'town-hall':[78,551],'clan-hall':[93,550],'card-hall':[84,524],home:[101,480],
  'hall-of-legends':[99,580],'world-boss-clearing':[102,580],'council-hall':[101,580]
}

export function roomData(key,id,index){
  const i=Math.max(index,0)
  const counter=counters[id]?.[i]
  const limits=clearance[id]??[92,508,405]
  const front=counter?.[1]??wall[id]??244
  const objects=[]
  const hall=id==='arena-district'||id==='battle-arena'||id==='pet-colosseum'
  const article=id==='cafeteria'?'meal':id==='tavern'?'tea':id==='card-hall'?'cards':
    ['shop','grand-marketplace','shinobi-outpost'].includes(id)?'goods':
    ['story-hall','mission-hall','clan-hall','ancient-archives','council-hall','town-hall','bank'].includes(id)?'book':'lamp'
  // These are free-standing props. A player can actually approach the back
  // or the front. Boots only collide with the base and supporting legs.
  if(!hall){
    const side=id==='cafeteria'||id==='tavern'?1:-1
    const x=300+side*(article==='lamp'?153:132)
    if(article==='lamp')objects.push({x,y:464,w:37,h:76,depth:16,kind:article})
    else{
      objects.push({x,y:468,w:79,h:61,depth:25,kind:article})
      if(article!=='goods')objects.push({x:x-side*46,y:491,w:35,h:42,depth:18,kind:'seat'})
    }
  }
  const fires=hearths[id]?.[i]??[]
  const torches=lamps[id]?.[i]??lamps[id]?.[0]??[[75,73],[524,73]]
  const rug=key==='moonshadow'&&id!=='card-hall'||key==='stormveil'&&id==='town-hall'?null:mat[id]
  const material=key==='central'||id==='battle-arena'||id==='jutsu-training'||id==='bank'&&key==='stormveil'?'stone':'wood'
  const surface=(x,y)=>{
    if(hall&&((x-300)/175)**2+((y-355)/126)**2<1)return 'sand'
    if(rug&&Math.abs(x-300)<rug[0]&&y<rug[1]&&y>front)return 'rug'
    return material
  }
  function blocked(x,y){
    if(x<68||x>532||y<front)return true
    const [left,right,end]=limits
    if(y<end&&(x<left||x>right))return true
    if(hall&&y<267&&Math.abs(x-300)>124)return true
    if(hall&&y>448&&Math.abs(x-300)>178)return true
    if(id==='crafter'&&y<309&&Math.abs(x-300)<112)return true
    if(id==='relic-dungeons'&&y<290&&Math.abs(x-300)>80)return true
    if(id==='celestial-tower'&&y<369&&Math.abs(x-300)>136)return true
    for(const obj of objects){
      if(y<obj.y+12&&y>obj.y-obj.depth-10&&Math.abs(x-obj.x)<obj.w*.5+18)return true
    }
    return false
  }
  return {front,counter,blocked,objects,torches,fires,surface}
}
