// Boot contact points in the original 144-pixel idle cells. For a
// three-quarter view the rear shoe rests higher on the floor plane.
const soles=[
  [[59,139,9],[89,139,9]],[[56,139,10],[89,130,12]],
  [[76,139,15]],[[91,139,12],[57,131,9]],[[55,138,9],[87,138,9]]
]
// The nine walking sheets use the same 96-pixel gait. Each pair records
// the center of the weight-bearing shoe and the last opaque row plus one.
const stance=[
  [[42,93],[41,93],[48,93],[54,94],[53,94],[52,94],[43,93],[41,93]],
  [[57,93],[52,93],[44,93],[65,93],[61,93],[61,93],[48,92],[55,93]],
  [[64,93],[56,94],[45,94],[35,93],[33,93],[40,93],[55,93],[62,93]],
  [[31,93],[58,93],[46,92],[43,93],[41,93],[45,93],[38,94],[34,93]],
  [[43,94],[43,94],[53,93],[53,94],[54,93],[55,93],[43,93],[43,93]]
]
export const gaitSole=(face,col)=>stance[face][col][1]
export const idleSole=face=>soles[face][0][1]
export function footfall(c){
  // These gradients are defined in local coordinates and can be shared by
  // all figures on the same canvas, including their reflected poses.
  const shadow=c.createRadialGradient(0,0,0,0,0,1)
  shadow.addColorStop(0,'#0d0712e8')
  shadow.addColorStop(.43,'#170b1678')
  shadow.addColorStop(1,'#13071600')
  function cast(x,y,w,h,a){
    c.save()
    c.translate(x,y)
    c.scale(w,h)
    c.globalAlpha*=a
    c.fillStyle=shadow
    c.fillRect(-1,-1,2,2)
    c.restore()
  }
  function boots(face,size){
    const unit=size/144
    const spots=soles[face]??soles[0]
    const baseline=spots[0][1]
    cast(3*unit,-3*unit,50*unit,13*unit,.58)
    for(const [x,y,w] of spots){
      cast((x-72)*unit,(y-baseline-.8)*unit,(w+6)*unit,4.9*unit,.95)
    }
    return baseline
  }
  function step(face,col,size){
    const x=(stance[face][col][0]-48)*size/96
    cast(x*.27,-.48,11,2.98,.68)
    cast(x,-.19,4.78,1.21,.94)
    return gaitSole(face,col)
  }
  return {cast,boots,step}
}
