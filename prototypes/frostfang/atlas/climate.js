// Paint these details only in the visible part of the current environment.
const tau=2*Math.PI
const {sin,cos}=Math
const coldLights=[[188,491],[356,484],[607,498],[681,512],[845,514],[935,499],
  [1161,487],[1288,497],[112,658],[242,630],[338,630],[519,654],[671,640],[853,641],
  [995,647],[1188,627],[1282,628],[1440,663]]
const chimneys=[[358,99],[468,69],[979,73],[1082,150],[627,104],
  [863,815],[454,716],[602,699],[1229,856],[1359,694],[293,867]]
function path(c,pts,width,ink){
  c.beginPath();c.moveTo(pts[0],pts[1])
  for(let n=2;n<pts.length;n+=2)c.lineTo(pts[n],pts[n+1])
  c.lineCap='round';c.lineJoin='round';c.lineWidth=width;c.strokeStyle=ink;c.stroke()
}

export function winter(c,t,{visible,pool,oval,density},still,weather,street){
  // The walkable quay has lights built into its parapet.
  if(!street)for(const [x,y] of coldLights){
    if(!visible(x,y,45))continue
    pool(x,y,26,31,'#a6ecff5a')
    oval(x,y,5.6,9,'#72caee5e')
    pool(x,y,7+sin(t*3.12+x),12,'#f4fcffbe')
    path(c,[x-4.8,y-6,x-5.1,y+.2,x-4.3,y+5],1.1,'#cbf5ffcd')
    path(c,[x+4,y-6,x+4.6,y-3],.8,'#fffbe0b3')
    path(c,[x-7,y-10,x-3,y-12,x+4,y-12,x+7,y-10],2.24,'#dbf2ff')
    for(let n=-1;n<2;n++){
      const xx=x+4.4*n+sin(x+n)*.77,dy=2.8+3.4*(1+sin(x*341.3+n*5.12))
      if(dy<4.9&&n===0)continue
      c.beginPath()
      c.moveTo(xx-1.17,y+7);c.lineTo(xx+1.24,y+7);c.lineTo(xx-.3,y+7+dy)
      c.fillStyle='#85b8d6c7';c.fill()
      path(c,[xx-.8,y+8,xx-.35,y+6+dy],.56,'#f0ffffcf')
    }
  }
  if(still)return
  for(const [x,y] of chimneys){
    if(!visible(x,y-24,62))continue
    for(let i=0;i<8*density;i++){
      const f=(t*.237+x*.426+i*.125)%1
      const w=3.1+12*f
      pool(x+f*f*(weather?weather.wind*34:27)+sin(t*1.6+f*7+x)*f*6,y-62*f,w,w*1.39,
        'rgba(218,236,255,'+(.45*(1-f))+')')
    }
  }
  if(visible(1324,456,90))for(let i=0;i<8*density;i++){
    const f=(i*.369+t*.4)%1
    const x=1285+sin(i*3.84)*28+6*i,y=454+cos(i*2.7)*11
    c.beginPath();c.ellipse(x,y,3+f*13,1+f*4,.08,0,tau)
    c.strokeStyle='rgba(204,255,248,'+(.5*(1-f))+')';c.lineWidth=.86;c.stroke()
    if(f<.26)oval(x,y-f*12,1,1.23,'#f1ffffbf')
  }
}

// The timber carts supply the collision footprint, shadows and depth.
export function orchardStall(c,images,s,t){
  c.translate(s.x,s.y);c.scale(s.w/68,s.h/61)
  for(const x of [-26,26]){
    path(c,[x,-3,x,-54],2.74,'#472d24')
    path(c,[x-.67,-5,x-.67,-53],.86,'#d79857')
  }
  for(let i=0;i<7;i++){
    const x=-35+i*10
    const sag=sin(2*t+.59*i)*.91
    c.beginPath();c.moveTo(x*.78,-57);c.lineTo((x+10)*.78,-57)
    c.lineTo(x+10,-41);c.quadraticCurveTo(x+5,-34+sag,x,-41);c.closePath()
    c.fillStyle=i%2?'#ecd397':'#933d25';c.fill()
    c.strokeStyle='#573220';c.lineWidth=.64;c.stroke()
  }
  path(c,[-28,-57,28,-57],1.69,'#5c351e')
  for(const x of [-19,0,18])c.drawImage(images.fruit,x-11,-35+sin(x)*2,22,21)
}

// Perched pose and one wing cycle for the creek and rooftop sparrows.
// The distant wing leads the near one. Fold the tips on the upstroke.
const birds=new WeakMap()
function sparrowStrip(){
  const sheet=document.createElement('canvas')
  sheet.width=13*64;sheet.height=64
  const pen=sheet.getContext('2d')
  const ink='#352329'
  function fill(d,color){pen.fillStyle=color;pen.fill(new Path2D(d))}
  function spot(x,y,r,color){
    pen.fillStyle=color
    pen.beginPath();pen.arc(x,y,r,0,tau);pen.fill()
  }
  function wing(d,far){
    const beat=cos(d),sweep=sin(d)
    const x=-4.6-1.27*sweep,y=-.7-6.32*beat
    const elbow=-.69-2.9*beat-1.5*sweep
    pen.save()
    if(far)pen.transform(.74,0,.04,.86,1.98,-.58)
    fill('M1 0 Q2 '+elbow+' -1 '+elbow+' L'+x+' '+y+
      ' l.96 '+(1.54*beat)+' -1.53 -.23 Q-2 1.34 .3 .6Z',ink)
    fill('M.9 -.4 Q1 '+elbow+' -1 '+(elbow+.25)+' L'+(x+.66)+' '+(y+.7*beat)+
      ' Q-2 .35 .9 .38Z',far?'#765038':'#b67340')
    if(!far)path(pen,[-.4,-.34,-1.31,elbow*.65,-2.21,elbow*.62],.35,'#eac58a')
    pen.restore()
  }
  for(let frame=0;frame<=12;frame++){
    const d=(frame-1)*tau/12
    pen.setTransform(4,0,0,4,64*frame+32,32)
    if(frame)wing(d+.36,true)
    else{
      path(pen,[-.88,.91,-.49,2.35,-1.2,2.48],.36,ink)
      path(pen,[.55,1.36,.84,2.37,1.66,2.45],.34,ink)
    }
    fill('M-1 -1 L-7.3 .25 -6.51 .66 -7.01 1.44 -1 .7Z',ink)
    fill('M-3.93 .43 Q-2 -2.2 1 -2.27 C3.5 -2.8 4 1.91 .51 1.96 Q-1.54 2 -3.93 .43','#54341f')
    fill('M-2 .42 Q.5 .8 2.76 -1.54 Q3.26 3.96 -2 .42','#eac992')
    spot(2.14,-1.72,1.83,ink)
    fill('M.68 -2.47 Q1.52 -4.58 3.86 -2.53 L2.88 -2.62 Q1 -2.25 .68 -1.5','#b5703e')
    fill('M1 -1.61 Q2.37 -.9 3.62 -1.31 Q2.76 -.17 1.36 -.53','#f3deae')
    fill('M3.54 -2.05 L5.58 -1.53 3.62 -1.23Z','#d9963f')
    spot(2.92,-2.12,.41,'#170f0b');spot(3,-2.26,.16,'#fff5cf')
    if(frame)wing(d,false)
    else{
      fill('M-4.8 .75 Q-1.61 -2.56 .73 -1.25 Q1.44 1.18 -4.8 .75',ink)
      fill('M-3.24 .1 Q-.26 -2.81 .51 -.73 L-.8 -.06Z','#aa6438')
      path(pen,[-2,-.26,-1.4,.14,-.6,.08],.32,'#e9bd79')
    }
  }
  return sheet
}
export function sparrow(c,phase,flying){
  let sheet=birds.get(c)
  if(!sheet){sheet=sparrowStrip();birds.set(c,sheet)}
  const cell=flying?1+Math.floor(phase*12/tau)%12:0
  c.drawImage(sheet,cell*64,0,64,64,-8,-8,16,16)
}

const flocks=[[1031,547,5],[466,505,4],[1326,556,3],[607,739,3]]
export function orchard(c,t,brush){
  // Sparrows move in a short arc between perches along the creek.
  for(const [x,y,amount] of flocks){
    if(!brush.visible(x,y,98))continue
    for(let j=0;j<amount;j++){
      const u=(t*.073+j*.019+x)%1
      const sweep=Math.min(1,Math.max(0,(u-.15)*2)),back=Math.min(1,Math.max(0,(u-.67)*4))
      const lift=sin(sweep*Math.PI)+sin(back*Math.PI)
      const dx=44*(cos(Math.PI*sweep)+1-cos(Math.PI*back))+j*11,dy=cos(j*14)*8
      c.save()
      c.globalAlpha*=1-.74*lift
      brush.oval(x+dx,y+dy,3.4,1.11,'#1b170c56')
      c.restore()
      c.save();c.translate(x+dx,y+dy-lift*(46+j*3)-2.46);c.scale(u>.66?1:-1,1)
      sparrow(c,t*23+j,lift>.025)
      c.restore()
    }
  }
}

export function blossoms(c,t,brush,x,y,w,h){
  for(let i=0;i<12*brush.density;i++){
    const a=t*(.69+i*.013)+i*7.3
    const px=x+w*(.38*sin(a*.57)+.07*cos(a*1.73))
    const py=y-h*(.49+.3*cos(a*.76))+.18*h*sin(a)
    c.globalAlpha=.28+.71*(.5+.5*sin(a*2.58))
    brush.pool(px,py,6.42,7.34,i%3?'#eab5ff':'#96fbff')
    brush.oval(px,py,1.04,1.35,'#fff4b6')
  }
  c.globalAlpha=1
  for(let j=0;j<7;j++){
    const dx=sin(j*28.6)*w*.33
    brush.pool(x+dx,y-h*(.5-.14*sin(j*7)),10+j,24,'rgba(190,100,244,'+(.15+.09*sin(t*1.91+j))+')')
  }
}

function sail(c,x,y,w,h,air,dark){
  // The corners stay secured to the yardarm. A common curve controls the
  // free edge and the three horizontal seams as the cloth fills with wind.
  const edge=(k,side)=>x+side*w*(.5-.11*k)+air*sin(k*Math.PI)+k*3
  c.beginPath()
  c.moveTo(x-w*.5,y);c.lineTo(x+w*.5,y)
  for(let i=1;i<=6;i++)c.lineTo(edge(i/6,1),y+i*h/6)
  c.quadraticCurveTo(x+3,y+h+4,edge(1,-1),y+h)
  for(let i=5;i>=0;i--)c.lineTo(edge(i/6,-1),y+i*h/6)
  const fabric=c.createLinearGradient(x-w/2,y,x+w/2,y+h/2)
  fabric.addColorStop(0,dark?'#182845':'#657890')
  fabric.addColorStop(.44,dark?'#425d8b':'#c4ccd2')
  fabric.addColorStop(1,dark?'#102641':'#858fa3')
  c.fillStyle=fabric;c.fill()
  c.strokeStyle='#3b2f32';c.lineWidth=.77;c.stroke()
  for(let j=1;j<4;j++){
    const u=j*.25
    path(c,[edge(u,-1),y+h*u,x+air+1,y+h*u+1.9,edge(u,1),y+h*u],.6,dark?'#6f869e':'#746958a8')
  }
  path(c,[x-w*.5-2,y,x+w*.5+2,y],1.37,'#8b6542')
  path(c,[x-w*.5,y-.48,x+w*.5,y-.48],.5,'#e2b989')
}

function boat(c,t,{oval,pool,images},cx,cy,size,sign){
  const swell=1.68*sin(1.84*t+cx)
  c.save();c.translate(cx+sin(t*.63)*3,cy+swell);c.scale(size*sign,size)
  oval(0,1,35,3.5,'#0a122a8a')
  for(let i=0;i<8;i++){
    const len=sin(i*9+t*3)*4
    oval(-23+sin(t*2+i)*3,6+i*2,7+len,.8,'#f1a95370')
    oval(4+cos(t+i)*7,5+i*1.72,14+len,.69,'#91d8fa52')
  }
  c.rotate(.034*sin(2.04*t+cx))
  if(images.coaster){
    c.drawImage(images.coaster,-39,-67,78,69)
    pool(-19,-15,14,10,'#ff9d5674')
    for(const side of [-1,1]){
      const tide=sin(3*t+side+cx)
      oval(side*(29+tide*3),-1+tide*.6,7+tide*3,.54,'#addef793')
      oval(side*(24-tide*4),1-tide,8-tide*4,.5,'#82c8e571')
    }
    c.restore()
    return
  }
  const wood='#442c28',brass='#dca768'
  path(c,[-35,-15,3,-66,35,-12],.78,'#32283a')
  path(c,[3,-9,3,-67],2.56,wood);path(c,[3.65,-10,3.65,-66],.67,brass)
  const wind=3.5+2.1*sin(1.77*t+cx)
  sail(c,3,-60,30,20,wind,false)
  sail(c,3,-38,36,18,wind*.85,true)
  path(c,[7,-36,1,-29,7,-29,2,-23],1.79,'#dedfdf')
  path(c,[3,-66,11,-65+sin(t*3),15,-64+sin(t*4)],2.51,'#c1472c')
  c.fillStyle='#2a1e23';c.fillRect(-26,-22,19,12)
  for(let i=0;i<3;i++){
    c.fillStyle='#f7b150';c.fillRect(-24+5.7*i,-20,4,6)
  }
  path(c,[-30,-22,-16,-27,-2,-22],3.11,'#1e2739')
  path(c,[-30,-23,-16,-28,-2,-23],.95,'#94bbcf')
  pool(-16,-17,17,12,'#ff9d56a3')
  for(let i=0;i<2;i++)oval(13+8*i,-13,4.4,4.1,'#95643c')
  c.beginPath();c.moveTo(-39,-18);c.quadraticCurveTo(-1,-4,40,-18)
  c.lineTo(31,-4);c.quadraticCurveTo(0,5,-31,-3);c.closePath()
  c.fillStyle=wood;c.fill();c.strokeStyle='#130e20';c.lineWidth=1.7;c.stroke()
  for(let j=0;j<3;j++){
    c.beginPath();c.moveTo(-37+3*j,-16+4.3*j);c.quadraticCurveTo(2,-4+3*j,38-3*j,-16+4.3*j)
    c.strokeStyle=j===0?brass:'#825239';c.lineWidth=1.46-j*.22;c.stroke()
  }
  for(let j=-3;j<4;j++)path(c,[j*8,-9-Math.abs(j),j*7.8,-1.3-Math.abs(j)*1.26],.77,'#b48257')
  oval(33,-16,2.32,2.86,'#ffdb83');pool(33,-16,12,14,'#ffa54da8')
  c.restore()
}
export function flotilla(c,t,brush,still){
  if(brush.visible(184,190,128)){
    c.save()
    c.translate(215,135);c.rotate(-.19)
    c.globalAlpha=.78
    sail(c,-10,-4,45,17,3.25+sin(t*2.45)*2,false)
    sail(c,17,14,21,13,1.6+sin(t*2.45),false)
    c.restore()
  }
  if(brush.visible(360,395,65))boat(c,t,brush,361,418,.72,1)
  if(brush.visible(44,730,124))boat(c,t+2,brush,43,742,.95,-1)
  if(brush.visible(1450,995,99))boat(c,t+5,brush,1446,998,.82,-1)
  if(still||!brush.visible(124,56,135))return
  const swell=Math.max(0,cos((t-2)*tau/11))**48
  if(swell>.01){
    c.save()
    c.globalAlpha=swell*.73
    brush.pool(113,45,121,94,'#85bdffb3')
    path(c,[148,0,112,24,127,23,88,56,99,53,71,70],2.1,'#d3ebff')
    path(c,[113,24,95,32,75,35,65,46],.73,'#cce3ff')
    c.restore()
  }
}
