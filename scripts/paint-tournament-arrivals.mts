import {fitCourtyard} from './fit-journey-courtyard.mts';

const [study,out]=process.argv.slice(2);
// The central crest is at the tournament rail; both wings stay clear of the shops.
await fitCourtyard(study,out,31,[[19,0],[23.6,.29],[26.5,.50],[36,1]],1.5);
