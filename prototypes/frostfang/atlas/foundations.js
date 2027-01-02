// All measurements refer to the sprite's foot line. The silhouette that
// covers a head and the space occupied on the street are independent.
const crowns=new Set(['pine','maple','apple','greenery','wisteria','cedars','shelter-fir',
  'lower-pine','snow-larch','shelf-firs','ledge-pine'])
const homes=new Set(['halls','homes','house','merchant-home','inkshop','woodland',
  'dyer','teahouse','arcade','tower','turret','signal-tower','gables','sled-shed','saltworker','rigger'])
const furniture={
  // Half width, depth behind the foot line, plinth height, lateral offset.
  // All four are fractions of the unmirrored art.
  'shelter-fir':[.302,.14,.19],'snow-larch':[.303,.14,.19],
  'shelf-firs':[.29,.14,.2],'ledge-pine':[.29,.14,.2],'lower-pine':[.285,.17,.21,.125],
  'fish-cart':[.42,.38,.21],sled:[.43,.33,.18],bench:[.4,.3,.22],
  kettle:[.435,.33,.18],nets:[.4,.38,.2],rigs:[.39,.39,.21],crates:[.43,.57,.2],
  'rime-outcrop':[.43,.49,.29],lotus:[.45,.47,.22],turret:[.31,.17,.09],peonies:[.38,.35,.22],
  caravan:[.43,.41,.29],wagon:[.42,.39,.27],flowers:[.48,.18,.12],
  silk:[.405,.38,.23],citrus:[.405,.39,.24],masks:[.37,.35,.19],
  'sun-lantern':[.235,.125,.18],lamp:[.305,.132,.18,.135],standard:[.452,.112,.19],
  'royal-guard':[.22,.1,.1],stormCoil:[.418,.148,.15],dockCoil:[.38,.148,.15],banner:[.165,.13,.13],
  pine:[.19,.124,.22,-.19],cedars:[.34,.142,.23,-.027],greenery:[.215,.138,.22,-.053],
  wisteria:[.27,.149,.22,-.045],apple:[.185,.14,.23,-.062],maple:[.232,.133,.22,-.068],
  register:[.4,.22,.15],sight:[.405,.29,.2],falcon:[.37,.27,.18],joiner:[.42,.34,.18]
}
const roofLines={
  'celestial-tower':.34,'relic-dungeons':.48,'grand-marketplace':.42,
  'battle-arena':.4,'arena-district':.39,'pet-colosseum':.4,'awakening-stone':.51,
  'town-hall':.39,'story-hall':.37,'jutsu-training':.39,'card-hall':.42,
  cafeteria:.41,shop:.43,bank:.46,home:.5,tavern:.45
}
export function foundation(item){
  const {x,y,w,h,key,id}=item
  if(item.root!=null)return {center:item.root,back:item.radius*1.1+3,right:item.radius+2,
    front:y+3,tree:false,hall:false,ring:false,foot:.15,eave:.48}
  const tree=crowns.has(key)
  const hall=!!id||homes.has(key)
  const ring=id==='battle-arena'||id==='arena-district'||id==='pet-colosseum'
  const tower=id==='celestial-tower'||key==='tower'||key==='signal-tower'
  const [span,depth,foot,offset=0]=furniture[key]??(tree?[.12,.112,.23]:
    ring?[.455,.454,.12]:tower?[.385,.25,.1]:hall?[id?.446:.428,.414,.112]:[.415,.39,.19])
  const right=w*span+5,back=Math.min(h*depth,ring?112:97)+3
  const center=x+(item.flip?-1:1)*offset*w
  return {center,back,right,front:y+4.5,tree,hall,ring,foot,
    eave:item.arch?.392:tree?.47:roofLines[id]??(hall?.435:.57)}
}

// Rasterise only the masonry, posts and trunks. A generous roof can cover
// a public lane. Clipped corners let the toe of a diagonal stride pass.
const portals={
  // Inner and outer edges of the piers, measured from the center of the gate.
  frostfang:[.054,.48],central:[.154,.445],'ashen-leaf':[.19,.47],
  moonshadow:[.18,.46],stormveil:[.172,.48]
}
export function gatePiers({x,w},place){
  const [inner,outer,shift=0]=portals[place]??portals.central
  const edge=x+w*shift
  return [[edge-outer*w-5,edge-inner*w+4],[edge+inner*w-4,edge+outer*w+5]]
}
export function layFoundations(items,block,place){
  for(const item of items){
    const {y,arch}=item
    if(arch){
      for(const [left,right] of gatePiers(item,place))block(left,y-item.h*.24,right,y+4)
      continue
    }
    const {center,back,right,front,tree,hall,ring}=foundation(item)
    const curved=ring||tree||item.fire||item.key==='lotus'
    block(center-right,y-back,center+right,front,(u,v)=>{
      const t=(front-v)/(back+front-y)
      const edge=curved?Math.sqrt(Math.max(.08,1-((t-.5)*1.86)**2)):
        1-Math.max(0,t-.74)*(hall?.61:.83)-Math.max(0,.16-t)*.67
      return Math.abs(u-center)<=right*edge
    })
  }
}
