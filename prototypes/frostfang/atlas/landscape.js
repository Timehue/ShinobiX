import {airborne,clamp,line,mist} from './weather-paint.js'
import {winterStreet} from './winter-street.js'
import {tempest} from './tempest.js'
import {grove} from './grove.js'
import {dyeCanal} from './dye-canal.js'
import {goldCourt} from './gold-court.js'
import {crossings} from './moonshadow.js'

const landscapes={frostfang:winterStreet,stormveil:tempest,'ashen-leaf':grove,moonshadow:dyeCanal,central:goldCourt}
const tints={frostfang:'#123066',stormveil:'#071e43','ashen-leaf':'#18204d',moonshadow:'#150832',central:'#20123d'}
const {sin,cos}=Math

// Painted scenery that passes *in front* of the feet. Only the strip of
// rail, lamp post or coping is brought forward, never its entire walkway.
const rails={
  frostfang:[
    [[322,530],[332,531],[327,584],[328,640],[325,657],[319,656],[318,583]],
    [[1231,530],[1240,531],[1257,590],[1260,644],[1253,652],[1247,597]],
    [[265,617],[273,618],[272,660],[263,659]],
    [[318,617],[328,616],[329,661],[319,661]],
    [[690,587],[703,585],[710,681],[690,681]],
    [[817,591],[832,586],[836,676],[818,676]],
    [[685,247],[705,246],[706,296],[686,296]],
    [[816,247],[835,247],[834,297],[816,297]]
  ],
  stormveil:[
    [[297,470],[357,471],[411,469],[411,475],[356,477],[299,476]],
    [[302,317],[352,310],[405,294],[436,277],[437,283],[406,300],[354,316],[303,323]],
    [[738,645],[754,645],[754,694],[738,694]],
    [[950,647],[966,647],[967,698],[950,698]]
  ],
  'ashen-leaf':[
    [[650,522],[660,501],[678,481],[694,474],[710,471],[725,478],[724,489],[702,484],[681,493],[659,531]],
    [[706,546],[721,513],[742,496],[769,477],[780,482],[777,497],[749,505],[728,519],[717,553]],
    [[1176,495],[1190,488],[1217,490],[1240,502],[1264,531],[1262,542],[1244,521],[1212,502],[1184,508]]
  ],
  central:[
    [[435,672],[461,649],[483,670],[469,681],[468,748],[453,748],[454,682]],
    [[919,672],[940,649],[962,670],[946,681],[947,748],[932,748],[934,682]]
  ],
  moonshadow:crossings.map(([x,y,r])=>{
    const points=[]
    for(let i=-8;i<=8;i++)points.push([x+r*i/8,y+3+12*(i/8)**2])
    for(let i=8;i>=-8;i--)points.push([x+r*i/8,y+13+12*(i/8)**2])
    return points
  })
}
const bounds=points=>{
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
  const x=Math.min(...xs),y=Math.min(...ys)
  return {points,x,y,w:Math.max(...xs)-x,h:Math.max(...ys)-y}
}
export function landscape(c,scene,brush,ground,images){
  const {layout,player,weather:w}=scene
  const {scale,key}=layout
  const width=layout.width/scale,height=layout.height/scale
  const zones=rails[key].map(bounds)
  const details=landscapes[key](c,scene,brush,ground,images)
  const terrain=images.terrain
  function restoreRails(){
    const sx=terrain.width/width,sy=terrain.height/height
    for(const {points,x,y,w,h} of zones){
      if(!brush.visible(x+w/2,y+h/2,Math.max(w,h)*.6))continue
      c.save();c.beginPath()
      for(const [u,v] of points)c.lineTo(u,v)
      c.closePath();c.clip()
      c.drawImage(terrain,x*sx,y*sy,w*sx,h*sy,x,y,w,h)
      c.restore()
    }
  }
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
      restoreRails()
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
