import {registerGallery,sample} from './project-journey-room.mts';

const [study,output]=process.argv.slice(2);
// Independent surveys across and down keep timber jambs and the speaking pipe
// straight. All three stair mouths still meet their original entry tiles.
const columns=[[-6,0],[1,206],[2.5,279],[4.5,375],[7,441],[10.1,612],[18.5,902],[21.5,1096],[23.5,1172],[32,1461]];
const rows=[[-5,0],[2.5,183],[3.25,314],[4.5,410],[5.1,485],[6.5,508],[8.5,545],[10.5,605],[12.5,689],[13.5,750],[16.5,856],[23,1076]];
const wall=[[-5,0],[-.8,181],[.7,280],[3.2,375],[4.5,425],[5.1,485],...rows.filter(([y])=>y>5.1)];
// Raise the gallery lintel above standing head height. The daylight stair has
// its own incline and keeps the original vertical survey at the east mouth.
await registerGallery(study,output,columns.map(([x,u])=>[x,u/1461]),rows.map(([y,v])=>[y,v/1076]),84,(x,y,v)=>{
    const east=Math.max(0,Math.min(1,(x-18)/4));
    return east*v+(1-east)*sample(wall,y)/1076;
},48);
