// Environmental effects only. One small noise buffer is shared across
// visits. All sources go through the game's existing SFX master and limiter.
const noise=new WeakMap()
const {random,sin,abs,min,max,hypot}=Math
const pan=x=>max(-.92,min(.92,x))
const materials={
  // Body, surface grit, contact duration and relative loudness.
  stone:[178,1860,.057,.105],stairs:[162,1420,.08,.11],wood:[114,775,.102,.112],
  snow:[229,3540,.17,.086],mud:[124,620,.119,.088],water:[318,2400,.15,.094],
  grass:[158,3020,.139,.064],sand:[151,1520,.14,.084],rug:[106,496,.067,.046]
}
const districts={
  frostfang:{air:[308,.064],water:[[108,461],[1352,482],[752,613]],flow:[1250,.122],event:'crackle'},
  stormveil:{air:[280,.085],water:[[231,466],[469,308],[1096,621]],flow:[916,.084],event:'canvas'},
  'ashen-leaf':{air:[1120,.049],water:[[632,503],[1352,525]],flow:[1750,.059],event:'bird'},
  moonshadow:{air:[364,.034],water:[[644,225],[782,551],[914,802]],flow:[1560,.062],event:'insect'},
  sunscar:{air:[489,.054],water:[[778,599],[1420,167]],flow:[1760,.065],event:'canvas'},
  central:{air:[366,.043],water:[[521,766],[881,766]],flow:[2140,.082],event:'bell'}
}
const rooms={
  'town-hall':'scroll','mission-hall':'scroll','clan-hall':'scroll','story-hall':'scroll',
  'ancient-archives':'scroll','council-hall':'scroll','hall-of-legends':'scroll',
  shop:'cloth','grand-marketplace':'market',bank:'coin','card-hall':'card',
  'battle-arena':'drill','arena-district':'drill','stat-training':'drill',
  'jutsu-training':'seal','awakening-stone':'seal','celestial-tower':'bell',
  'relic-dungeons':'drop','world-boss-clearing':'canvas','shinobi-outpost':'cloth',
  home:'paw','pet-colosseum':'paw',hospital:'drop',crafter:'forge',tavern:'cup',cafeteria:'bowl'
}

function texture(ctx){
  if(noise.has(ctx))return noise.get(ctx)
  const buffer=ctx.createBuffer(1,32768,16000)
  const data=buffer.getChannelData(0)
  for(let i=0;i<data.length;i++)data[i]=2*random()-1
  noise.set(ctx,buffer)
  return buffer
}

function mixer(bus,scene){
  const ctx=bus.context,sample=texture(ctx),sources=new Set()
  const master=ctx.createGain(),filter=ctx.createBiquadFilter()
  master.gain.value=.0001
  master.connect(bus.output)
  filter.type='lowpass'
  filter.Q.value=.4
  filter.frequency.value=9300
  filter.connect(master)
  master.gain.setTargetAtTime(.85,ctx.currentTime,.15)
  function channel(out,side){
    const gain=ctx.createGain(),panner=ctx.createStereoPanner?.()
    if(panner){
      panner.pan.value=pan(side)
      gain.connect(panner);panner.connect(out)
    }else gain.connect(out)
    const level=gain.gain
    level.value=0
    return {gain,level,position:panner?.pan}
  }
  function airSource(hz,out=filter){
    const voice=channel(out,0)
    const hiss=ctx.createBufferSource(),screen=ctx.createBiquadFilter()
    hiss.buffer=sample
    hiss.loop=true
    screen.type='bandpass'
    screen.frequency.value=hz
    screen.Q.value=.65
    hiss.connect(screen);screen.connect(voice.gain)
    hiss.playbackRate.value=.8+random()*.24
    hiss.start(0,random()*sample.duration)
    sources.add(hiss)
    return {...voice,frequency:screen.frequency}
  }
  // Very short one-shots share an upper voice bound, including delayed
  // droplets. A stalled tab cannot accumulate an unbounded queue.
  function hit(hz,seconds,level,side,delay=0,end=0,tone=false,attack=.005){
    if(sources.size>=19||level<.0007||ctx.state!=='running')return
    const t=ctx.currentTime+delay
    const v=channel(master,side)
    const sound=tone?ctx.createOscillator():ctx.createBufferSource()
    let freq
    if(tone){
      sound.type='sine'
      freq=sound.frequency
      sound.connect(v.gain)
    }else{
      sound.buffer=sample
      sound.loop=true
      const band=ctx.createBiquadFilter()
      band.type='bandpass';band.Q.value=1.34
      freq=band.frequency
      sound.connect(band);band.connect(v.gain)
    }
    freq.setValueAtTime(hz,t)
    if(end)freq.exponentialRampToValueAtTime(end,t+seconds)
    v.level.setValueAtTime(0,t)
    v.level.linearRampToValueAtTime(level,t+min(attack,seconds*.32))
    v.level.exponentialRampToValueAtTime(.0001,t+seconds)
    sound.onended=()=>{sources.delete(sound);sound.disconnect();v.gain.disconnect()}
    sources.add(sound)
    if(tone)sound.start(t)
    else sound.start(t,random()*sample.duration)
    sound.stop(t+seconds+.01)
  }
  const {layout,player,weather:w}=scene
  const spec=districts[layout.key]
  const air=airSource(spec.air[0]),flow=airSource(spec.flow[0]),near=airSource(414,master)
  const rain=layout.key==='stormveil'?airSource(2840):null
  let event=2+random()*2,detail=1.9,foot=0,space,interval=0
  function point(x,y,radius){
    const dx=x-player.x/layout.scale,dy=y-player.y/layout.scale
    const g=max(0,1-hypot(dx,dy)/radius)
    return {g:g*g,p:pan(dx/(radius*.57))}
  }
  function cue(kind,p,g){
    if(g<.017)return
    const pitch=.91+.18*random()
    const tick=(hz,s,level,d=0,end=0,tone=false,a=.005)=>hit(pitch*hz,s,level*g,p,d,pitch*end,tone,a)
    switch(kind){
      case 'coin':case 'bowl':case 'cup':
        tick(1060,.1,.045);tick(kind==='coin'?2115:751,.22,.017,.008,0,true)
        tick(3260,.19,.005,.009,0,true);break
      case 'forge':
        tick(264,.12,.12);tick(1464,.31,.024,.017,0,true);tick(2870,.22,.013,.02,0,true)
        tick(4724,.1,.073);break
      case 'drill':
        tick(475,.22,.118,0,130);tick(99,.21,.035,.037,57,true);break
      case 'scroll':case 'card':case 'canvas':case 'cloth':
        tick(kind==='canvas'?703:1977,.32,.05,0,804,false,.051)
        tick(1345,.18,.044,.105,389);break
      case 'drop':case 'seal':
        tick(522,.14,.012,0,1204,true)
        tick(1874,.2,.018,.016,3134);break
      case 'bell':
        for(const [hz,a,r] of [[421,.015,2.8],[859,.007,2.1],[1322,.004,1.7],[2261,.002,.71]])
          tick(hz,r,a,0,0,true,.012)
        break
      case 'crackle':
        for(let i=0;i<3;i++)tick(1477+1756*random(),.036+random()*.05,.065,random()*.37,500)
        break
      case 'bird':
        tick(2211,.14,.01,0,3327,true,.028);tick(3218,.17,.008,.145,1992,true,.04);break
      case 'insect':
        for(let i=0;i<4;i++)tick(4243,.061,.0034,i*.071,4480,true,.013)
        break
      case 'bamboo':
        tick(616,.092,.014,0,438,true);tick(1374,.09,.049);break
      case 'market':
        // Distant, overlapping speech-like formants amid moving goods.
        for(let i=0;i<4;i++){
          const hz=340+random()*320
          tick(hz,.38,.048,i*.215,hz*.79,false,.081)
          tick(hz*2.72,.35,.021,i*.215,hz*2,false,.077)
        }
        break
      case 'paw':
        tick(473,.072,.069);tick(318,.075,.048,.14);break
    }
  }
  function ease(v,to,fade=.22){v?.setTargetAtTime(to,ctx.currentTime,fade)}
  function update(dt){
    interval-=dt
    const id=scene.indoor
    if(space!==id){
      space=id
      interval=0
      detail=.6
      ease(filter.frequency,id?480:9300,.095)
    }
    if(interval>0)return
    dt=.117-interval
    interval=.117
    const outer=(id?.17:scene.wide?.52:1)
    const local=rooms[id]
    const oven=local==='forge'||local==='bowl'||local==='cup'
    const wind=abs(w.wind)
    ease(air.level,outer*spec.air[1]*(.71+.31*wind))
    ease(air.frequency,spec.air[0]*(.82+.17*wind))
    if(rain)ease(rain.level,w.rain*.071*outer)
    let best={g:0,p:0}
    for(const [x,y] of spec.water){
      const source=point(x,y,layout.key==='frostfang'&&x<200?793:386)
      if(source.g>best.g)best=source
    }
    ease(flow.level,(.08+best.g)*spec.flow[1]*outer)
    ease(flow.position,best.p)
    const market=layout.key==='central'?point(345,852,439):null
    ease(near.level,id?oven?.046:local==='market'?.041:.019:(market?.g??0)*.063)
    ease(near.position,id?0:(market?.p??0))
    ease(near.frequency,id?oven?698:local==='seal'?920:264:388+57*sin(ctx.currentTime))
    event-=dt;detail-=dt;foot-=dt
    if(id){
      if(detail<=0){
        // Hearth ambience runs freely. The smith supplies the timed blows.
        cue(local==='forge'||oven&&random()<.47?'crackle':local,random()*.8-.4,.29+random()*.21)
        detail=2.73+random()*4.81
      }
      return
    }
    if(event<=0){
      const kind=spec.event
      event=kind==='bell'?21+random()*16:1.84+random()*4.4
      const src=kind==='bell'?point(701,327,1080):kind==='crackle'?point(753,543,444):null
      cue(kind,src?.p??(random()*1.7-.85),src?.g??(kind==='bird'?w.day*.64:kind==='insect'?.15+w.night*.79:.33+wind*.14))
    }
    if(detail<=0){
      detail=1.63+random()*2.6
      if(market)cue('market',market.p,market.g*(1-.54*w.night))
      if(layout.key==='moonshadow')cue('bamboo',random()-.5,.37)
      if(layout.key==='stormveil')cue('drop',random()-.5,.26)
    }
    if(foot<=0&&market){
      foot=.43
      for(const p of scene.people){
        if(p.moving&&!p.hidden&&(p.kind==='patrol'||p.kind==='royal-guard')){
          const v=point(p.x/layout.scale,p.y/layout.scale,180)
          if(v.g>.09){hit(197,.132,.093*v.g,v.p);hit(797,.062,.037*v.g,v.p,.014);break}
        }
      }
    }
  }
  function step(material,run,left){
    const [body,grit,len,volume]=materials[material]??materials.stone
    const side=left?-.073:.073
    const v=volume*(run?1:.81)*(.93+.14*random())
    const speed=.9+.18*random()
    hit(body*speed,len*1.34,v,side,0,body*.54)
    hit(body*.79,.084,v*.16,side,0,body*.48,true)
    hit(grit*speed,len,v*.63,side,.014,grit*.55)
    if(material==='water'||material==='mud')hit(638,.112,v*.44,side,.052,1593)
    if(material==='snow'||material==='grass')hit(2340,.112,v*.34,side,.083,3141)
  }
  function close(){
    for(const source of sources){
      try{source.stop();source.disconnect()}catch{ /* Already finished. */ }
    }
    sources.clear()
    filter.disconnect();master.disconnect()
  }
  return {close,update,step,service:id=>cue(rooms[id],0,.6),
    forge(smith){
      if(!smith)return cue('forge',-.18,.42)
      if(scene.indoor)return
      const f=point(smith.x/layout.scale,smith.y/layout.scale,292)
      cue('forge',f.p,f.g*.61)
    },
    strike(p){
      if(scene.indoor)return
      hit(107,2.73,.29,p,0,58,false,.26)
      hit(237,1.86,.143,p,.153,76,false,.18)
      hit(73,1.27,.137,p,.58,46,false,.13)
    },
    door(entering){
      hit(392,.24,.082,0,0,198)
      hit(158,.14,.104,0,entering?.103:.03,87)
      hit(1083,.079,.048,0,.11)
    }}
}

export function soundscape(scene,shell,connect,signal){
  let graph,unsubscribe,disabled=false,active=false,unlocked=!!navigator.userActivation?.hasBeenActive
  function drop(){
    try{graph?.close()}catch{ /* This context may already have been reclaimed. */ }
    graph=undefined
  }
  function sync(){
    if(disabled||signal.aborted||!active||!unlocked||!scene.options.sound)return drop()
    try{
      const bus=connect?.()
      if(!bus)return drop()
      unsubscribe??=bus.listen(sync)
      graph??=mixer(bus,scene)
    }catch{disabled=true;drop()}
  }
  function gesture(event){
    if(event.repeat||event.type==='keydown'&&event.target!==document.body&&event.target!==shell.getRootNode().host)return
    unlocked=true
    sync()
  }
  function play(action,a,b,d){
    if(!graph)return
    try{graph[action](a,b,d)}catch{disabled=true;drop()}
  }
  shell.addEventListener('pointerdown',gesture,{signal,capture:true})
  window.addEventListener('keydown',gesture,{signal,capture:true})
  signal.addEventListener('abort',()=>{unsubscribe?.();drop()},{once:true})
  return {
    sync,
    resume(){if(!active){active=true;sync()}},
    suspend(){active=false;drop()},
    update:dt=>play('update',dt),
    step:(material,run,left)=>play('step',material,run,left),
    forge:smith=>play('forge',smith),
    strike:p=>play('strike',p),
    door:enter=>play('door',enter),
    service:id=>play('service',id)
  }
}
