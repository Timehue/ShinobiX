const {sin,cos,PI}=Math
const clamp=n=>Math.min(1,Math.max(0,n))
const smooth=v=>clamp(v)**2*(3-2*clamp(v))
const fronts={frostfang:.68,stormveil:1.32,'ashen-leaf':.84,moonshadow:.43,central:.62}

// Local sunlight changes independently of the simulation clock. Never
// replay minutes of gusts, lightning or sound after a tab was suspended.
export function weather(scene){
  const {layout:{key},lowMotion}=scene
  const state={night:0,gold:0,dawn:0,day:1,lamps:0,wind:0,gust:0,cloud:0,
    rain:0,flash:0,bolt:0,fog:0,sun:0,sky:'day',drift:0,time:0}
  let next=0,hour=0,night=0,gold=0,lightning=-1,clock=0
  const seed=key.length*321+key.charCodeAt(0)
  const strength=fronts[key]
  function update(dt,ms){
    if(ms>=next||!next){
      const date=new Date()
      hour=date.getHours()+date.getMinutes()/60+date.getSeconds()/3600
      const delta=Math.abs(hour-12)
      night=smooth((delta-5.3)/2.25)
      gold=smooth(1-Math.abs(delta-6.15)/1.7)
      if(!next){state.night=night;state.gold=gold;clock=(Date.now()/1000+seed)%7200}
      next=ms+6000
    }
    const rate=lowMotion?1:1-Math.exp(-dt*.56)
    state.night+=(night-state.night)*rate
    state.gold+=(gold-state.gold)*rate
    state.dawn=hour<12?state.gold:0
    state.day=1-state.night
    state.lamps=smooth((state.night+state.gold*.42-.1)/.79)
    state.sky=state.night>.73?'night':state.gold>.11?(hour<12?'dawn':'dusk'):'day'
    const sun=-sin((hour-12)*PI/12)
    if(!state.time)state.sun=sun
    else state.sun+=(sun-state.sun)*rate
    if(!lowMotion)clock+=dt
    state.time=clock
    const t=clock
    const front=.5+.33*sin(t*.041+seed)+.16*sin(t*.094)
    state.cloud=clamp(front*(key==='stormveil'?1.19:key==='central'?.44:.69))
    state.gust=smooth((.5+.3*cos(t*.41)+.17*sin(t*.81)+.12*sin(t*1.23)-.46)*2.74)
    state.wind=strength*((key==='stormveil'?.59:.21)+sin(.103*t)*.41+cos(t*.27)*.29+state.gust*.91)
    state.drift+=lowMotion?0:dt*state.wind
    state.rain=key==='stormveil'?.36+.64*state.cloud:0
    state.fog=clamp(.13+state.cloud*.34+state.night*.28+state.dawn*.36)
    state.flash=0
    if(key==='stormveil'&&!lowMotion){
      // A soft, single sky pulse. The thunder rolls in after the light.
      const id=Math.floor(t/37),u=t-37*id
      const at=7+6*sin(id*17.13)
      const age=u-at
      state.bolt=880+385*cos(id*7.33)
      if(age>=0&&age<1.55)state.flash=smooth(age/.14)*Math.exp(-Math.max(0,age-.14)*3.37)
      if(age>=1.1&&age<1.26&&id!==lightning){
        lightning=id
        scene.sound?.strike((state.bolt-768)/760)
      }
    }
  }
  return {state,update}
}
