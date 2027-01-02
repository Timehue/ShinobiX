import {drawPlayer} from './actor-sheet.js'

// Paths and the local spatial index are built once when entering a street.
// Paths clip just the actor being painted. The scenery, light, shadow and
// water underneath remain intact without copying pixels from the terrain.
const cell=128,margin=26
export function foreground(scene,images){
  const {layout:map,covers=[]}=scene
  const {scale,width}=map
  const cols=Math.ceil(width/cell)+2
  const buckets=[]
  for(const [front,...points] of covers){
    let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity
    const path=new Path2D()
    for(let i=0;i<points.length;i+=2){
      const x=points[i]*scale,y=points[i+1]*scale
      if(i)path.lineTo(x,y)
      else path.moveTo(x,y)
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
    }
    path.closePath()
    // Invert each contour separately so overlapping posts and crossbars
    // never cancel each other at the join.
    path.rect(l-128,t-128,r-l+256,b-t+256)
    const part={path,points,l:l-margin,t:t-10,r:r+margin,b:Math.min(front*scale,b+55)}
    for(let row=Math.max(0,Math.floor(part.t/cell));row<=Math.floor(part.b/cell);row++)
      for(let col=Math.max(0,Math.floor(part.l/cell));col<=Math.floor(part.r/cell);col++)
        (buckets[row*cols+col]??=[]).push(part)
  }
  const shadow=document.createElement('canvas')
  shadow.width=120;shadow.height=126
  const ink=shadow.getContext('2d')
  ink.setTransform(3,0,0,3,60,111)

  // The ground itself cannot be made transparent. If a statue actually
  // hides the player, show the equipped silhouette through it in warm ink.
  // Visible parts of the body are painted in full color immediately above.
  function trace(c,x,y,stamp,ratio){
    ink.globalCompositeOperation='source-over'
    ink.clearRect(-20,-37,40,42)
    drawPlayer(ink,images,scene.banks,scene.player,34,stamp*.001,scene.lowMotion)
    ink.globalCompositeOperation='source-in'
    // Contrast on both white-hot lantern glass and dark stone. Use
    // the actual outline at the current stride, including equipment.
    ink.fillStyle='#1c1522'
    ink.fillRect(-20,-37,40,42)
    c.save()
    c.translate(x,y)
    c.scale(ratio,ratio)
    const alpha=c.globalAlpha
    c.globalAlpha=alpha*.31
    c.drawImage(shadow,-21,-37,40,42)
    c.drawImage(shadow,-19,-37,40,42)
    c.drawImage(shadow,-20,-36,40,42)
    ink.fillStyle='#ffe39e'
    ink.fillRect(-20,-37,40,42)
    c.globalAlpha=alpha*.25
    c.drawImage(shadow,-20,-37,40,42)
    ink.globalCompositeOperation='destination-out'
    drawPlayer(ink,images,scene.banks,scene.player,32,stamp*.001,scene.lowMotion)
    c.globalAlpha=alpha*.94
    c.drawImage(shadow,-20,-37,40,42)
    c.restore()
  }
  function clip(c,x,y,stamp,ratio,lift=0){
    const nearby=buckets[Math.floor(y/cell)*cols+Math.floor(x/cell)]
    if(!nearby)return false
    let veiled=false
    if(stamp!=null){
      let left=false,right=false,center=false
      for(const part of nearby){
        if(x<part.l||x>part.r||y<part.t||y>=part.b)continue
        left||=contains(part.points,(x-3)/scale,(y-20)/scale)
        right||=contains(part.points,(x+3)/scale,(y-20)/scale)
        center||=contains(part.points,x/scale,(y-19)/scale)
        if(center||left&&right){veiled=true;trace(c,x,y-lift,stamp,ratio);break}
      }
    }
    for(const part of nearby){
      if(x<part.l||x>part.r||y<part.t||y>=part.b)continue
      c.clip(part.path,'evenodd')
    }
    return veiled
  }
  return {clip,trace}
}

export function contains(vertices,x,y){
  let inside=false
  for(let i=0,j=vertices.length-2;i<vertices.length;j=i,i+=2){
    const a=vertices[i+1],b=vertices[j+1]
    if((a>y)!==(b>y)&&x<vertices[i]+(vertices[j]-vertices[i])*(y-a)/(b-a))inside=!inside
  }
  return inside
}
