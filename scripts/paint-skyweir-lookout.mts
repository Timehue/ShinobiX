import { registerGallery } from './project-journey-room.mts';

// The two flights, west loggia and front sill each have an authored walk row.
const [source,output]=process.argv.slice(2);

const columns=[[-3,0],[1,.113],[3,.202],[8.5,.471],[15.8,.789],[21,1]];
const rows=[[-4,0],[.8,.336],[4.8,.413],[8.90,.473],[10.15,.556],[11.90,.615],[13.16,.7],[16.8,.85],[18,.892],[21,1]];
await registerGallery(source,output,columns,rows,78);
