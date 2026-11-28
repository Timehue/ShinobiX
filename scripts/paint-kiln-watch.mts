import { registerGallery } from './project-journey-room.mts';

const [source,output]=process.argv.slice(2);
// The stove, bunk end and porch each land on the same clay floor.
const columns=[[-2,0],[1.6,.118],[4.8,.38],[6.5,.496],[8.8,.681],[11.5,.875],[15,1]];
const rows=[[-5,0],[2,.464],[3.9,.556],[5.9,.64],[7.85,.776],[8.6,.87],[9.6,.94],[11,1]];
await registerGallery(source,output,columns,rows,74);
