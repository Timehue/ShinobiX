import sharp from 'sharp';
import {fieldScenery} from '../shared/first-pact-journey-world';
import {readPlate,color} from './project-journey-room.mts';

// Survey points are world coordinates followed by the corresponding painted pixel.
// They pin landings, turns and doorsteps without squaring off the shore between them.
const surveys:Record<string,{native:[number,number];pins:number[][]}>={
    'signal-notch':{native:[1536,1024],pins:[
        [-4,-4,0,0],[50,-4,1536,0],[-4,32,0,1024],[50,32,1536,1024],
        [1.5,25.5,131,829],[4.5,21.5,184,707],[11.5,19.5,382,648],
        [17.5,20.5,581,688],[26,21.4,914,710],[37.5,20.5,1169,694],[39.5,21.5,1228,716],
        [10.5,16.5,372,566],[8,13.5,323,480],[13.1,13.7,492,451],
        [15.2,13.7,537,448],[20.7,13.7,678,503],[22,13.7,710,509],
        [25,13.4,764,487],[25,10.3,808,393],[27.5,8.3,859,344],
        [32.5,8.5,970,334],[35.5,7.5,1088,306],[37.5,4.5,1188,238],
        [40.5,7.5,1235,300],[43.5,2.4,1359,173],[44.5,-4,1373,0],
    ]},
    'fry-pools':{native:[1507,1044],pins:[
        [-4,-4,0,0],[48,-4,1507,0],[-4,32,0,1044],[48,32,1507,1044],
        [-4,23.5,0,797],[1.5,23.5,177,789],[8.5,18,392,678],[11.5,14.2,454,538],
        [3.6,12.5,199,476],[8.5,12.5,357,493],[8.5,7.5,340,342],
        [14.5,6.5,519,300],[18.5,6.5,673,298],[21.5,7.5,731,326],
        [18.3,14.2,675,535],[21.5,14.2,745,530],[25.5,14.2,825,531],
        [32.5,11.3,1047,465],[36.5,9.8,1166,407],[42.5,7.5,1343,350],
        [38.5,16.5,1220,578],[37.5,19.5,1228,705],[31.5,21.5,1080,768],
        [30.5,20.5,1051,720],[21,28,626,952],
    ]},
};

const [id,input,output]=process.argv.slice(2),survey=surveys[id];
if(!survey)throw Error('Missing survey for '+id);
const plate=await readPlate(input);
const [,left,top,across,down]=fieldScenery[id]!.groundInset!;
const width=Math.round(across*40),height=Math.round(down*40),pixels=Buffer.alloc(width*height*3);
const [nw,nh]=survey.native;
// Interpolate local offsets on a fine lattice. Edge pins carry the skyline and
// water beyond the camera while nearby surveyed crossings keep their exact span.
const cell=5,cols=Math.ceil(width/cell)+1,rows=Math.ceil(height/cell)+1;
const uGrid=new Float32Array(cols*rows),vGrid=new Float32Array(cols*rows);
for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const u=i*cell/width,v=j*cell/height,x=left+u*across,y=top+v*down;
    let sum=0,dx=0,dy=0;
    for(const [wx,wy,sx,sy] of survey.pins){
        const r=(wx-x)**2+(wy-y)**2,w=1/(.001+r*r);
        sum+=w;dx+=w*(sx/nw-(wx-left)/across);dy+=w*(sy/nh-(wy-top)/down);
    }
    uGrid[j*cols+i]=u+dx/sum;vGrid[j*cols+i]=v+dy/sum;
}
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const k=Math.floor(j/cell)*cols+Math.floor(i/cell),fx=(i%cell)/cell,fy=(j%cell)/cell;
    const interp=(grid:Float32Array)=>(grid[k]*(1-fx)+grid[k+1]*fx)*(1-fy)+(grid[k+cols]*(1-fx)+grid[k+cols+1]*fx)*fy;
    const u=interp(uGrid),v=interp(vGrid);
    for(let c=0;c<3;c++)pixels[(j*width+i)*3+c]=color(plate,u,v,c);
}
await sharp(pixels,{raw:{width,height,channels:3}}).webp({quality:86,effort:6}).toFile(output);
