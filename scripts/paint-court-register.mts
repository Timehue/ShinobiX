import { registerGallery } from './project-journey-room.mts';

const [source, output] = process.argv.slice(2);
// The counter, brass runner and exit sill share the registrar's existing approach.
await registerGallery(source, output, [[-1,0],[1.5,.078],[6.5,.5],[11.5,.818],[15,1]],
    [[-5,0],[2,.505],[3,.548],[5.8,.599],[10.5,.91],[13,1]], 79);
