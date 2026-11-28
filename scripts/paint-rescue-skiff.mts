import {registerGallery} from './project-journey-room.mts';

const [study,output]=process.argv.slice(2);
// Register the landing and two crew stations from the standing figure's feet.
// With the skiff made fast, the plank and the stern must meet on every frame.
const columns=[[-1,0],[1.5,185],[3.5,354],[5.5,512],[7.5,672],[11.5,985],[17,1422]];
const rows=[[-1,0],[4.92,476],[5.92,581],[7.92,702],[8.92,764],[9.92,837],[13,1106]];
await registerGallery(study,output,columns.map(([x,u])=>[x,u/1422]),rows.map(([y,v])=>[y,v/1106]),85,undefined,100);
