/** Prints Rill's save at a level (argv[2]) as JSON, for the live play-throughs, which cannot import the server. */
import { maxedSaveAtLevel } from './maxed-fighter-fixture.js';

process.stdout.write(JSON.stringify(maxedSaveAtLevel(Number(process.argv[2]) || 20, true, 'Taijutsu')));
