// The frontier and predecessor lists are reused by tap paths, residents
// and indoor walks. Generations avoid clearing the grid on a quick retap.
export function roadSearch(mask,cols,step,point,index,clear){
  const size=mask.length
  const directions=[-1,1,-cols,cols+1,cols,-cols-1,-cols+1,cols-1]
  const heap=new Int32Array(size+1),slot=new Int32Array(size)
  const stamp=new Uint32Array(size),parent=new Int32Array(size)
  const cost=new Int32Array(size),priority=new Int32Array(size)
  let count=0,run=0
  function insert(i){
    let at=slot[i]||++count
    while(at>1){
      const head=at>>1,v=heap[head]
      if(priority[v]<=priority[i])break
      heap[at]=v;slot[v]=at;at=head
    }
    heap[at]=i;slot[i]=at
  }
  function take(){
    const first=heap[1],tail=heap[count--]
    slot[first]=-1
    if(!count)return first
    let at=1
    while(at*2<=count){
      let child=at*2
      if(child<count&&priority[heap[child+1]]<priority[heap[child]])child++
      const v=heap[child]
      if(priority[v]>=priority[tail])break
      heap[at]=v;slot[v]=at;at=child
    }
    heap[at]=tail;slot[tail]=at
    return first
  }
  return (from,to)=>{
    count=0
    if(++run===0xffffffff){stamp.fill(0);run=1}
    const start=index(from.x,from.y)
    const tx=Math.round(to.x/step),ty=Math.round(to.y/step)
    let best=start,nearest=Infinity
    stamp[start]=run;cost[start]=priority[start]=slot[start]=0
    insert(start)
    while(count){
      const i=take(),cx=i%cols,cy=Math.floor(i/cols)
      const sq=(cx-tx)**2+(cy-ty)**2
      if(sq<nearest){best=i;nearest=sq}
      if(!sq)break
      for(const offset of directions){
        const n=i+offset
        if(!mask[n]||stamp[n]===run&&slot[n]<0)continue
        const nx=n%cols,ny=Math.floor(n/cols)
        if(Math.abs(cx-nx)>1)continue
        const diagonal=nx!==cx&&ny!==cy
        if(diagonal&&(!mask[cy*cols+nx]||!mask[ny*cols+cx]))continue
        // Prefer the middle of a lane to scraping a wall for one pixel.
        const tight=!mask[n-cols]||!mask[n+cols]||!mask[n-1]||!mask[n+1]
        const g=cost[i]+(diagonal?14:10)+(tight?3:0)
        if(stamp[n]===run&&cost[n]<=g)continue
        if(stamp[n]!==run)slot[n]=0
        stamp[n]=run;parent[n]=i;cost[n]=g
        const dx=Math.abs(nx-tx),dy=Math.abs(ny-ty)
        priority[n]=g+10*Math.max(dx,dy)+4*Math.min(dx,dy)
        insert(n)
      }
    }
    // Pull long straight runs into a single stride. Keep a bend when
    // skipping it would pass through even one blocked corner.
    const back=[]
    for(let i=best;i!==start;i=parent[i])back.push(point(i))
    const path=[]
    let anchor=from
    for(let end=back.length-1;end>=0;){
      let reach=end
      while(reach>0&&clear(anchor,back[reach-1]))reach--
      if(reach===0&&nearest===0&&clear(anchor,to))anchor={x:to.x,y:to.y}
      else anchor=back[reach]
      path.push(anchor)
      end=reach-1
    }
    return path
  }
}
