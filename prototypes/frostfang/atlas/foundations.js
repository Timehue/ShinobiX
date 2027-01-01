// All measurements refer to the sprite's foot line. The silhouette that
// covers a head and the space occupied on the street are independent.
const crowns=new Set(['pine','maple','apple','greenery','wisteria','cedars','shelter-fir',
  'lower-pine','snow-larch','shelf-firs','ledge-pine'])
const homes=new Set(['halls','homes','house','merchant-home','inkshop','woodland',
  'dyer','teahouse','arcade','tower','signal-tower','gables','sled-shed','saltworker','rigger'])
const furniture={
  // half width, fraction of height occupied, height of solid footing
  'fish-cart':[.42,.38,.21],sled:[.43,.33,.18],bench:[.4,.3,.22],
  kettle:[.36,.29,.18],nets:[.4,.38,.2],rigs:[.39,.39,.21],crates:[.43,.57,.2],
  'rime-outcrop':[.43,.49,.29],lotus:[.45,.47,.22],peonies:[.38,.35,.22],
  caravan:[.43,.41,.29],wagon:[.42,.39,.27],flowers:[.48,.18,.12],
  silk:[.405,.38,.23],citrus:[.405,.39,.24],masks:[.37,.35,.19],
  'sun-lantern':[.13,.13,.18],lamp:[.14,.14,.18],standard:[.14,.08,.19],
  'royal-guard':[.22,.1,.1],pylon:[.24,.17,.14],banner:[.12,.12,.13],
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
  const tree=crowns.has(key)
  const hall=!!id||homes.has(key)
  const ring=id==='battle-arena'||id==='arena-district'||id==='pet-colosseum'
  const tower=id==='celestial-tower'||key==='tower'||key==='signal-tower'
  const [span,depth,foot]=furniture[key]??(tree?[key==='cedars'?.19:.1,.105,.23]:
    ring?[.44,.44,.12]:tower?[.34,.225,.1]:hall?[.407,.394,.112]:[.4,.38,.19])
  const right=w*span+3.6,back=Math.min(h*depth,ring?102:86)
  const post=key==='standard'||key==='banner'
  const center=x+(post?w*(item.flip?.22:-.22):0)
  return {center,back,right,front:y+3.1,tree,hall,ring,foot,
    eave:item.arch?.392:tree?.47:roofLines[id]??(hall?.435:.57)}
}

// Rasterise only the masonry, posts and trunks. A generous roof can cover
// a public lane. Clipped corners let the toe of a diagonal stride pass.
export function layFoundations(items,block){
  for(const item of items){
    const {x,y,w,arch}=item
    if(arch){
      for(const side of [-1,1]){
        const cx=x+w*(side===1?.247:-.204)
        block(cx-w*.083,y-35,cx+w*.083,y+4)
      }
      continue
    }
    const {center,back,right,front,tree,hall,ring}=foundation(item)
    const curved=ring||tree||item.fire||item.key==='lotus'
    block(center-right,y-back,center+right,front,(u,v)=>{
      const t=(front-v)/(back+3.1)
      const edge=curved?Math.sqrt(Math.max(.08,1-((t-.5)*1.86)**2)):
        1-Math.max(0,t-.74)*(hall?.61:.83)-Math.max(0,.16-t)*.67
      return Math.abs(u-center)<=right*edge
    })
  }
}
