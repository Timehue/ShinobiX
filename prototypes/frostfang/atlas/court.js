const tau=Math.PI*2
const wave=t=>Math.sin(t*tau)

// A standard is fixed along the hoist. Wind bends a strip of silk in
// depth, foreshortens its folds, then lifts the tips of the forked hem.
function standard(c,t,s,brush) {
  c.translate(s.x,s.y-s.h*.742)
  c.scale(s.h/90,s.h/90)
  t+=s.x*.004
  const navy=s.y<640
  const length=40+wave(t*.17)*2
  const gust=.76+.22*wave(t*.23)
  function cloth(u,v) {
    const phase=u*6.8-t*3.54+v*.8
    const depth=9*gust*u*Math.sin(phase)
    return [u*length+1.5+u*2.7*Math.cos(phase)-depth*.28,
      v*28+3.7*u+2.3*Math.sin(u*Math.PI)+depth*.49+u*u*wave(t*.61-v*.21)*2.1]
  }
  const panel=(a,b,d,e,tint)=>{
    c.fillStyle=tint
    c.beginPath()
    c.moveTo(...a);c.lineTo(...b);c.lineTo(...d);c.lineTo(...e)
    c.closePath();c.fill()
  }
  // A matching base color keeps anti-aliased folds joined at low zoom.
  c.beginPath()
  for(let i=0;i<=18;i++)c.lineTo(...cloth(i/18,0))
  c.lineTo(...cloth(.78,.5))
  for(let i=18;i>=0;i--)c.lineTo(...cloth(i/18,1))
  c.fillStyle=navy?'#102453':'#810e21'
  c.fill()
  const fill=navy?[16,47,105]:[154,15,27]
  for(let i=0;i<15;i++){
    const u=i/15,b=(i+1)/15,f=.78+.27*Math.sin(6.8*(u+.035)-t*3.54+.9)
    const v=Math.max(0,(u-.78)/.44),w=Math.max(0,(b-.78)/.44)
    const color='rgb('+fill.map(k=>Math.round(k*f+14*f)).join(',')+')'
    panel(cloth(u,v),cloth(b,w),cloth(b,1-w),cloth(u,1-v),color)
    for(const j of [0,1]){
      const g=j?-.056:.056
      panel(cloth(u,j),cloth(b,j),cloth(b,j+g),cloth(u,j+g),f>.84?'#ffda78':'#b6792c')
    }
  }
  for(const v of [0,1]) {
    const [x,y]=cloth(1,v)
    brush.line(c,x,y,x+1.4,y+3.8,.86,'#5b1d18')
    brush.oval(x+1.4,y+4.1,1.12,1.84,'#efb947')
  }
  const [x,y]=cloth(.393,.50)
  c.translate(x,y);c.rotate(.08+.14*wave(t*.58))
  c.fillStyle='#ffe493'
  for(let j=0;j<12;j++){
    c.rotate(tau/12)
    c.beginPath();c.moveTo(-.79,5.7);c.lineTo(.79,5.7);c.lineTo(0,j%3===0?10:8.4);c.fill()
  }
  brush.oval(0,0,4.65,4.65,'#ffdf74')
  brush.oval(-.5,-.5,2.97,2.97,'#ffeeb0')
}

function fountain(c,t,s,{pool,oval,flecks,glimmer,line,fractional}) {
  // All eight jets originate at the lotus bud. The water rises through
  // the center before fanning out into the actual marble basin.
  c.translate(s.x,s.y-s.h*.92)
  c.scale(s.w/101,s.h/63)
  t+=s.x*.007
  c.lineCap='round'
  pool(0,27,43,18,'#f8a53167')
  pool(0,-9,16,19,'#ffe7a6c2')
  for(let i=0;i<8;i++){
    const a=tau*(i+.5)/8
    const dx=38*Math.cos(a),dy=32+13*Math.sin(a)
    const rise=20+6*wave(t*.19+i*.36)+wave(t*.72+i*.1)*1.4
    const duration=.86+dy*.004
    c.beginPath()
    c.moveTo(0,0)
    c.quadraticCurveTo(dx/2,-rise*2,dx,dy)
    c.lineWidth=2.55;c.strokeStyle='#ffbf449f';c.stroke()
    c.lineWidth=1.14;c.strokeStyle='#fff8cce8';c.stroke()
    for(let j=0;j<9;j++){
      const [a,b,d]=flecks[i*9+j]
      const f=fractional(a+t/duration)
      const x=dx*f+(b-.5)*4*f
      const y=dy*f*f-4*rise*(1-f)*f
      oval(x,y,.49+d*.68,.84+d*.8,'#fff1c9ef')
    }
    glimmer(c,t*1.88,dx,dy,7,2.8,.98,i*.43)
    pool(dx,dy,7,4,'#ffffffaa')
    for(let j=0;j<4;j++){
      const [a,b,d]=flecks[80+j+i*4]
      const f=fractional(t*(2.12+b)+a)
      oval(dx+(d-.5)*9*f,dy-(3+16*b)*f*(1-f),.94-.46*f,.84,'#f6ffffca')
    }
  }
  for(let i=0;i<32;i++){
    const [a,b,d]=flecks[117+i]
    const f=fractional(a+t*(.91+b*.56))
    const x=(d-.5)*15*f
    const y=-4*(30+b*6+wave(t*.39)*3)*f*(1-f)
    line(c,x,y,x,y+2+2.5*Math.abs(2*f-1),.65+d,'#ffeaa5df')
  }
}

export function royalProp(c,time,s,brush) {
  if(s.key==='standard')standard(c,time,s,brush)
  if(s.key==='lotus')fountain(c,time,s,brush)
  if(s.key==='sun-lantern'){
    c.globalCompositeOperation='lighter'
    for(const side of [-1,1])brush.pool(s.x+side*s.w*.31,s.y-s.h*.62,16+2*wave(time+s.x),17,'#ff9a3178')
  }
  if(s.key==='royal-guard') {
    const a=wave(time*.38+s.y)
    if(a>.77)brush.sparkle(c,s.x+s.w*.36,s.y-s.h*.93,(a-.77)*9,'#fff7cd')
  }
}
