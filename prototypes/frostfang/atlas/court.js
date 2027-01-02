const tau=Math.PI*2
const wave=t=>Math.sin(t*tau)

// Keep the hoist fixed to the pole and sample complete strips of the
// embroidered silk. Its fold and the gold thread travel together.
function standard(c,t,s,brush) {
  const cloth=brush.images.courtSilk
  if(!cloth)return
  c.translate(s.x,s.y-s.h*.752)
  c.scale(s.h/90,s.h/90)
  t+=s.x*.004
  const gust=.68+.29*wave(t*.23)
  const length=44+wave(t*.17)*2
  const edge=cloth.height/2,row=s.y<640?edge:0
  const slices=16
  let x=.64,y=0
  for(let n=1;n<=slices;n++){
    const u=n/slices,phase=u*6.8-t*3.54
    const end=.64+u*(length+gust*2.4*Math.cos(phase))
    const tip=2.1*Math.sin(Math.PI*u)+u*(2.2+3.1*gust*Math.sin(phase))
    const slope=(tip-y)/(end-x)
    c.save()
    c.transform(1,slope,0,1,x,y)
    c.drawImage(cloth,cloth.width*(n-1)/slices,row,cloth.width/slices,edge,0,0,end-x+.29,30)
    c.restore()
    x=end
    y=tip
  }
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
    c.lineWidth=2.25;c.strokeStyle='#90efe871';c.stroke()
    c.lineWidth=.83;c.strokeStyle='#fff7d6c4';c.stroke()
    for(let j=0;j<9;j++){
      const [a,b,d]=flecks[i*9+j]
      const f=fractional(a+t/duration)
      const x=dx*f+(b-.5)*4*f
      const y=dy*f*f-4*rise*(1-f)*f
      oval(x,y,.31+d*.46,.52+d*.73,'#ecffffeb')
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
    line(c,x,y,x,y+1.4+1.7*Math.abs(2*f-1),.41+d*.66,'#f7ffffcc')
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
