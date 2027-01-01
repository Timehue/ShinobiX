// The street uses one opaque backing canvas and a transparent paint layer
// for the hand-drawn actors, architecture and signs. No framebuffer copy,
// readback or texture upload on a stride. The same instance list can be
// painted by Canvas when WebGL isn't available or its context is lost.
const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec2 origin;
layout(location=1) in vec4 basis;
layout(location=2) in vec4 region;
layout(location=3) in float opacity;
layout(location=4) in vec2 corner;
uniform vec4 camera;
out vec2 uv;
out float fade;
void main(){
  vec2 unit=corner;
  vec2 world=origin+basis.xy*unit.x+basis.zw*unit.y;
  gl_Position=vec4((world*camera.xy+camera.zw)*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  uv=region.xy+unit*region.zw;
  fade=opacity;
}`
const pixel=`#version 300 es
precision highp float;
uniform sampler2D page;
in vec2 uv;
in float fade;
out vec4 color;
void main(){color=texture(page,uv)*fade;}`
const stride=11,limit=1536

function pipeline(gl,terrain,atlas,instances){
  function compile(type,source){
    const shader=gl.createShader(type)
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    return shader
  }
  const program=gl.createProgram()
  const vert=compile(gl.VERTEX_SHADER,vertex),frag=compile(gl.FRAGMENT_SHADER,pixel)
  gl.attachShader(program,vert);gl.attachShader(program,frag)
  gl.linkProgram(program)
  gl.deleteShader(vert);gl.deleteShader(frag)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Street shading unavailable')
  gl.useProgram(program)
  const camera=gl.getUniformLocation(program,'camera')
  const corners=gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER,corners)
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),gl.STATIC_DRAW)
  gl.enableVertexAttribArray(4)
  gl.vertexAttribPointer(4,2,gl.FLOAT,false,0,0)
  const buffer=gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
  gl.bufferData(gl.ARRAY_BUFFER,instances.byteLength,gl.DYNAMIC_DRAW)
  let offset=0
  for(const [i,count] of [2,4,4,1].entries()){
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i,count,gl.FLOAT,false,4*stride,4*offset)
    gl.vertexAttribDivisor(i,1)
    offset+=count
  }
  gl.disable(gl.DEPTH_TEST)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
  function upload(image){
    const texture=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D,texture)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image)
    return texture
  }
  const base=upload(terrain),sprites=upload(atlas)
  if(gl.getError()!==gl.NO_ERROR)throw Error('Street texture unavailable')
  return {
    paint(view,n){
      const {width,height,ox,oy,z}=view
      gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight)
      gl.uniform4f(camera,z/width,z/height,ox/width,oy/height)
      gl.bindTexture(gl.TEXTURE_2D,base)
      gl.bufferSubData(gl.ARRAY_BUFFER,0,instances,0,stride)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,1)
      if(n>1){
        gl.bindTexture(gl.TEXTURE_2D,sprites)
        gl.bufferSubData(gl.ARRAY_BUFFER,0,instances,stride,(n-1)*stride)
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n-1)
      }
    },
    destroy(){
      gl.deleteBuffer(corners);gl.deleteBuffer(buffer);gl.deleteTexture(base);gl.deleteTexture(sprites);gl.deleteProgram(program)
    }
  }
}

export function streetBatch(scene,c,terrain,atlas,signal){
  const canvas=c.canvas
  const instances=new Float32Array(stride*limit)
  const span=atlas.width,rise=atlas.height
  let n=0,layer,gl,gpu,cancel,dead=false
  function destroy(){
    cancel?.()
    cancel=null
    if(layer){
      layer.removeEventListener('webglcontextlost',lost)
      layer.remove()
    }
    if(gl){
      gpu?.destroy()
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
    gpu=gl=layer=null
  }
  function fallback(){
    dead=true
    destroy()
    scene.budget.fault()
  }
  function lost(event){
    event.preventDefault()
    if(!signal.aborted&&event.currentTarget===layer&&gpu)fallback()
  }
  function fits(){
    return layer.width===canvas.width&&layer.height===canvas.height
  }
  function busy(){
    return dead||signal.aborted||scene.lowMotion||scene.budget.light||scene.wide||scene.player.moving||
      scene.entry||scene.indoor||scene.path.length||scene.pinching||document.hidden||!canvas.width||!canvas.height
  }
  function mount(){
    if(busy()||gpu&&fits())return
    if(gpu)destroy()
    try{
      layer=document.createElement('canvas')
      layer.width=canvas.width
      layer.height=canvas.height
      layer.className='terrain-batch'
      layer.hidden=true
      layer.setAttribute('aria-hidden','true')
      gl=layer.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,
        powerPreference:'low-power',failIfMajorPerformanceCaveat:true})
      if(!gl||Math.max(terrain.width,terrain.height,span,rise)>gl.getParameter(gl.MAX_TEXTURE_SIZE)){
        dead=true;destroy();return
      }
      gpu=pipeline(gl,terrain,atlas,instances)
      layer.addEventListener('webglcontextlost',lost)
      canvas.after(layer)
    }catch{fallback()}
  }
  // A resized live WebGL canvas can keep drawing into a surface that
  // WebKit no longer displays. Keep the old size intact while the viewport
  // settles. The same frame paints on Canvas until a matching layer is ready.
  function warm(){
    if(cancel||busy())return
    if(!gpu)return idle()
    const {width,height}=canvas
    const handle=setTimeout(()=>{
      cancel=null
      if(width===canvas.width&&height===canvas.height&&!busy()&&!fits())idle()
    },500)
    cancel=()=>clearTimeout(handle)
  }
  function idle(){
    if(typeof requestIdleCallback==='function'){
      const handle=requestIdleCallback(deadline=>{
        cancel=null
        if(deadline.timeRemaining()>4)mount()
      })
      cancel=()=>cancelIdleCallback(handle)
    }else{
      const handle=setTimeout(()=>{cancel=null;mount()},250)
      cancel=()=>clearTimeout(handle)
    }
  }
  signal.addEventListener('abort',destroy,{once:true})
  function stamp(tile,x,y,wx,wy,hx,hy,alpha=1){
    if(alpha<=.002||n>=limit)return
    let i=n++*stride
    instances[i++]=x;instances[i++]=y
    instances[i++]=wx;instances[i++]=wy;instances[i++]=hx;instances[i++]=hy
    instances[i++]=tile[0];instances[i++]=tile[1]
    instances[i++]=tile[2];instances[i++]=tile[3]
    instances[i]=Math.min(1,alpha)
  }
  const full=[0,0,1,1]
  function begin(){
    n=0
    stamp(full,0,0,scene.layout.width,0,0,scene.layout.height)
  }
  function flush(view){
    if(gpu&&fits()&&!scene.wide&&!scene.budget.light){
      try{
        if(gl.isContextLost()||!gl.drawingBufferWidth||!gl.drawingBufferHeight)throw Error('Street surface lost')
        gpu.paint(view,n)
        layer.hidden=false
        c.save()
        c.resetTransform()
        c.clearRect(0,0,canvas.width,canvas.height)
        c.restore()
        return
      }catch{fallback()}
    }
    if(layer&&!layer.hidden)layer.hidden=true
    c.drawImage(terrain,0,0,scene.layout.width,scene.layout.height)
    c.save()
    const {ox,oy,z,dpr}=view
    const k=z*dpr
    for(let i=stride;i<n*stride;i+=stride){
      c.globalAlpha=instances[i+10]
      c.setTransform(instances[i+2]*k,instances[i+3]*k,instances[i+4]*k,instances[i+5]*k,
        instances[i]*k+ox*dpr,instances[i+1]*k+oy*dpr)
      c.drawImage(atlas,instances[i+6]*span,instances[i+7]*rise,instances[i+8]*span,instances[i+9]*rise,0,0,1,1)
    }
    c.restore()
    warm()
  }
  return {stamp,begin,flush,fallback,get accelerated(){return !!gpu&&!layer.hidden}}
}
