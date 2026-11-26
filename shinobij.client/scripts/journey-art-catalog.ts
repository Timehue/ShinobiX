import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import type {Plugin} from 'vite';
import {packedDataExpression,PACKED_DATA_IMPORT} from './packed-world-data.mjs';

const registry='virtual:journey-art-catalog';
// Retired scenery and regional studies stay in source until a location earns its place.
const retired=new Set(['atlas','travelers','landmarks','maple','floodbell-market','hawk-perch',
    'home-bank','slipway','slipway-house','room','tournament-lobby','siv-kitchen','west-shaft','rescue-skiff',
    'letter-steps','gull-rock','rag-mill','sheet-loft','cart-yard','shepherd-steps','fry-pools','signal-notch','signal-notch-cut','wick-tiles','skiff-gunwale']);

export function journeyArtCatalog(client:string):Plugin{
    const directory=join(client,'src/assets/first-pact/journey');
    return {
        name:'journey-art-catalog',
        resolveId(id){if(id===registry)return '\0'+id;},
        load(id){
            if(id!=='\0'+registry)return;
            const names=readdirSync(directory,{withFileTypes:true})
                .filter(file=>file.isFile()&&file.name.endsWith('.webp'))
                .map(file=>file.name.slice(0,-5))
                .filter(name=>!retired.has(name)&&!name.startsWith('atlas.')&&!/^(estuary|orchard|quarry|pass)-(court|ground|joinery)$/.test(name)).sort();
            const urls=names.map((_,i)=>'art'+i);
            const imports=names.map((name,i)=>'import '+urls[i]+' from '+JSON.stringify('/src/assets/first-pact/journey/'+name+'.webp?url&no-inline')+';');
            // File URLs are resolved by Vite. Only the compact names ship in the lazy map chunk.
            return [...imports,PACKED_DATA_IMPORT,'const urls=['+urls.join(',')+'];',
                'const names='+packedDataExpression(JSON.stringify(names))+';',
                'export default Object.fromEntries(names.map((name,i)=>[name,urls[i]]));'].join('\n');
        },
    };
}
