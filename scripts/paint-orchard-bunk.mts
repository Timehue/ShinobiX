import { registerGallery } from './project-journey-room.mts';

const [source,output]=process.argv.slice(2);
// Register the foot of the quilt and the single threshold to the orchard door.
const columns=[[-2,0],[1.5,.105],[3.6,.255],[5,.368],[6.5,.494],[11.4,.896],[15,1]];
const rows=[[-5,0],[1,.452],[2.1,.558],[4.5,.639],[7.15,.805],[8.5,.87],[9.6,.945],[11,1]];
await registerGallery(source,output,columns,rows,74);
