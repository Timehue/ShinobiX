// Build-time street painting. Draw in the map artist's coordinates, before
// upload. This keeps the paving, falloff, shadow and trim on the same page
// on Canvas and WebGL, with no stitching, filters or extra loads on a walk.
import {join} from 'node:path'
import sharp from 'sharp'
import {foundation,gatePiers} from './foundations.js'

export const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x)
export const repeat=(x,w)=>x-w*Math.floor(x/w)

export async function pavement(here,path,scale){
  const source=sharp(path)
  const size=await source.metadata()
  const w=Math.round(size.width*scale),h=Math.round(size.height*scale)
  const data=await source.resize(w,h,{fit:'fill'})
    .sharpen({sigma:1.12,m1:.48,m2:1.16,x1:3,y2:8,y3:13})
    .removeAlpha().raw().toBuffer()
  async function material(key,width,height){
    const image=sharp(join(here,'art/fixtures',key+'.webp'))
    if(width)image.resize(Math.round(width*scale),Math.round(height*scale),{fit:'fill'})
    const {data,info}=await image.ensureAlpha().raw().toBuffer({resolveWithObject:true})
    return {data,w:info.width,h:info.height}
  }
  function area(x0,y0,x1,y1,paint){
    const l=Math.max(0,Math.floor(x0*scale)),r=Math.min(w,Math.ceil(x1*scale))
    const t=Math.max(0,Math.floor(y0*scale)),b=Math.min(h,Math.ceil(y1*scale))
    for(let y=t;y<b;y++)for(let x=l;x<r;x++)paint(3*(y*w+x),(x+.5)/scale,(y+.5)/scale)
  }
  function mix(i,r,g,b,a){
    if(a<=0)return
    data[i]=Math.min(255,data[i]*(1-a)+r*a+.5)
    data[i+1]=Math.min(255,data[i+1]*(1-a)+g*a+.5)
    data[i+2]=Math.min(255,data[i+2]*(1-a)+b*a+.5)
  }
  function sample(i,art,x,y,a=1,tint=1){
    const col=Math.floor(x),row=Math.floor(y)
    if(col<0||col>=art.w||row<0||row>=art.h)return
    const j=4*(col+row*art.w),b=art.data
    mix(i,b[j]*tint,b[j+1]*tint,b[j+2]*tint,a*b[j+3]/255)
  }
  // Sample in fractional texture coordinates for fitted decks. Blend in
  // premultiplied alpha so the open gaps in rigging stay clean.
  function uv(i,art,s,t,strength=1,tint=1){
    if(s<=0||t<=0||s>=1||t>=1||strength<=0)return
    const x=s*(art.w-1),y=t*(art.h-1),u=Math.floor(x),v=Math.floor(y)
    const dx=x-u,dy=y-v,b=art.data
    let weight=0,r=0,g=0,blue=0
    for(let row=0;row<2;row++)for(let col=0;col<2;col++){
      const j=4*((v+row)*art.w+u+col)
      const a=b[j+3]*(col?dx:1-dx)*(row?dy:1-dy)
      weight+=a;r+=a*b[j];g+=a*b[j+1];blue+=a*b[j+2]
    }
    if(weight>0)mix(i,r*tint/weight,g*tint/weight,blue*tint/weight,strength*weight/255)
  }
  function pool(x,y,rx,ry,[r,g,b],amount){
    area(x-rx,y-ry,x+rx,y+ry,(i,u,v)=>{
      const d=((u-x)/rx)**2+((v-y)/ry)**2
      if(d<1)mix(i,r,g,b,amount*(1-d)**3)
    })
  }
  // One texture is projected along each uninterrupted section. Parameter
  // t is distance travelled along the edge. Depth measured in street units
  // varies with the angle of the wall in this elevated camera.
  function ribbon(points,radius,paint,squash=1){
    const runs=[]
    let length=0
    for(let n=1;n<points.length;n++){
      const [x,y]=points[n-1],[u,v]=points[n]
      const dx=u-x,dy=(v-y)*squash,len=Math.hypot(dx,dy)
      runs.push({x,y,dx,dy,len,at:length})
      length+=len
    }
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
    area(Math.min(...xs)-radius,Math.min(...ys)-radius,Math.max(...xs)+radius,
      Math.max(...ys)+radius,(i,x,y)=>{
        let best=radius**2,along=0,side=0
        for(const seg of runs){
          const u=x-seg.x,v=(y-seg.y)*squash
          const p=Math.max(0,Math.min(1,(u*seg.dx+v*seg.dy)/seg.len**2))
          const d=(u-p*seg.dx)**2+(v-p*seg.dy)**2
          if(d>=best)continue
          best=d
          along=seg.at+p*seg.len
          side=seg.dx*v-seg.dy*u
        }
        if(best<radius**2)paint(i,x,y,along,Math.sqrt(best)*(side<0?-1:1),length)
      })
  }
  // A shadow is made from the same cut and shear as its source. Blur is
  // small and local so joints stay grounded without outlining the cutout.
  async function sprite(key,x,y,width,height,skew=0,tint=1){
    const art=await material(key,width,height)
    const alpha=await sharp(art.data,{raw:{width:art.w,height:art.h,channels:4}})
      .extractChannel('alpha').blur(scale*1.65).raw().toBuffer()
    area(x-width/2+Math.min(0,skew),y,x+width/2+Math.max(0,skew),y+height,(i,u,v)=>{
      const t=(v-y)/height,s=.5+(u-x-skew*t)/width
      if(s<0||s>=1||t<0||t>=1)return
      const a=Math.floor(s*art.w),b=Math.floor(t*art.h)
      if(b>2)mix(i,21,15,34,alpha[a+(b-3)*art.w]*.0021)
      sample(i,art,a,b,1,tint)
    })
  }
  // Seats do not change with the time of day. Put the diffuse contact
  // and the thin dark seam at the sill in the backing painting. The sun,
  // reflections, moving feet and weather are still rendered live.
  function contacts(layout,fixtures){
    const {scale:s,key}=layout
    const shade=(x,y,rx,ry,a)=>pool(x/s,y/s,rx/s,ry/s,[21,16,37],a)
    for(const item of [...layout.scenery(),...fixtures.uprights]){
      const {y,w,h}=item
      if(item.arch){
        for(const [l,r] of gatePiers(item,key)){
          shade((l+r)/2,y-h*.032,(r-l)*.92,h*.117,.93)
          shade((l+r)/2,y-h*.019,(r-l)*.82,7,.81)
        }
        continue
      }
      const {center:x,right,back,tree,hall,ring}=foundation(item)
      const spread=tree?Math.max(w*.46,right):right
      shade(x,y-back*.23,spread*1.69,back*.85+4,.63)
      shade(x,y-1.76,spread*1.4,7.8,.69)
      if(hall&&!ring){
        // A broad flat facade sits flat out to both corners.
        for(const sign of [-1,1])shade(x+sign*.62*spread,y-2.5,spread*.81,8.2,.53)
      }
    }
    for(const [x,y,r] of fixtures.posts)pool(x,y,r*1.7+2,r*.39+4,[24,15,31],.61)
  }
  async function webp(quality,layout,fixtures){
    if(fixtures)contacts(layout,fixtures)
    return sharp(data,{raw:{width:w,height:h,channels:3}})
      .webp({quality,effort:5,smartSubsample:true}).toBuffer()
  }
  return {area,pool,ribbon,material,mix,sample,sprite,uv,webp}
}
