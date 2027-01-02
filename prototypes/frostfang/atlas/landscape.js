import {airborne,clamp,line,mist} from './weather-paint.js'
import {winterStreet} from './winter-street.js'
import {tempest} from './tempest.js'
import {grove} from './grove.js'
import {dyeCanal} from './dye-canal.js'
import {goldCourt} from './gold-court.js'

const landscapes={frostfang:winterStreet,stormveil:tempest,'ashen-leaf':grove,moonshadow:dyeCanal,central:goldCourt}
const tints={frostfang:'#123066',stormveil:'#071e43','ashen-leaf':'#18204d',moonshadow:'#150832',central:'#20123d'}
const {sin,cos}=Math

export function landscape(c,scene,brush,ground,images){
  const {layout,player,weather:w}=scene
  const {scale,key}=layout
  const width=layout.width/scale,height=layout.height/scale
  const details=landscapes[key](c,scene,brush,ground,images)
  const terrain=images.terrain
  function back(view){
    if(scene.wide)return
    const t=scene.seconds
    c.save();c.scale(scale,scale)
    // The mountains and distant roofs move just a fraction behind the
    // nearest roof line. The base stays registered to the painted horizon.
    const far=key==='central'?128:key==='ashen-leaf'?107:key==='stormveil'?73:68
    if(!scene.lowMotion&&view.oy>-far*scale*view.z){
      const offset=Math.min(3,Math.max(-3,((view.width*.5-view.ox)/(view.z*scale)-width*.5)*.005))
      c.save()
      c.transform(1,0,-offset/far,1,offset,0)
      c.drawImage(terrain,0,0,terrain.width,far*terrain.height/height,0,0,width,far)
      c.restore()
    }
    details.back?.()
    if(w.dawn>.06){
      for(let i=0;i<6;i++){
        mist(c,brush,202+i*219+sin(.17*t)*27,210+(i*193)%590,156,24,i,t*.37,w.dawn*.18,'#fef0ce')
      }
    }
    c.restore()
  }
  function walkway(){
    if(scene.wide)return
    c.save();c.scale(scale,scale)
    details.walkway?.()
    c.restore()
    const beat=scene.bridgeBeat
    if(beat&&!scene.lowMotion){
      const dt=scene.seconds-beat.t
      if(dt<.5){
        const x=beat.x,y=beat.y+sin(dt*17)*.94
        c.save()
        c.globalAlpha=.33*(1-dt*2)
        if(key!=='moonshadow')line(c,x-12,y,x+12,y+.64,1.25,'#ffefbf')
        else line(c,x,y-8,x,y+8,1.24,'#ffcd98')
        c.restore()
      }
    }
  }
  function prop(s){
    c.save()
    c.globalAlpha*=1-s.hiddenBy
    details.prop(s)
    c.restore()
  }
  function front(visible,view){
    c.save()
    c.scale(scale,scale)
    if(!scene.wide){
      details.front?.()
    }
    c.restore()
    // Evening warmth and cool ambient shadow have independent ramps so
    // the palette cannot switch abruptly at either side of sunset.
    c.save()
    if(!scene.wide&&!scene.lowMotion&&!scene.budget.light){
      for(let i=0;i<6;i++){
        const x=((w.drift*14+i*477)%2460+2460)%2460-300
        const y=274+i*199+85*sin(w.time*.131+i)
        if(!brush.visible(x/scale,y/scale,421))continue
        c.globalAlpha=(key==='stormveil'?.19:.086)*w.cloud
        brush.pool(x,y,427,189,'#12214a')
      }
    }
    function wash(color,amount){
      if(amount<.002)return
      c.globalAlpha=amount;c.fillStyle=color;c.fillRect(0,0,layout.width,layout.height)
    }
    wash('#ff9c4c',w.gold*.136)
    wash(tints[key],w.night*(view.width<540?.192:.243))
    if(w.flash>.01)wash('#b5e3ff',w.flash*.159)
    c.globalAlpha=1
    if(!scene.wide){
      for(const s of visible){
        if(s.portal&&s.portal.halo>.12)brush.pool(s.portal.x,s.y,43,15,'rgba(255,210,120,'+s.portal.halo*.18+')')
        if(s.id&&w.lamps>.05&&s.hiddenBy<.2){
          const color=key==='moonshadow'?'222,134,255':'255,178,81'
          brush.pool(s.x,s.y-s.h*.182,s.w*.33,s.h*.19,'rgba('+color+','+w.lamps*.174+')')
        }
      }
      if(w.night>.02){
        brush.pool(player.x,player.y-9,72,60,'rgba(254,232,185,'+clamp(.122*w.night)+')')
      }
    }
    c.restore()
  }
  function sky(view){airborne(c,scene,brush,view)}
  return {back,walkway,front,sky,prop}
}
