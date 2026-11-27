import {createHash} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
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
    let wildlifeDirectory='/src/assets/first-pact/journey/';
    let production=false;
    return {
        configResolved(config){production=config.command==='build';},
        buildStart(){
            if(!production)return;
            const files=readdirSync(directory).filter(name=>/^wild-(standard|rare)-\d+\.webp$/.test(name)).sort();
            const revision=createHash('sha256');
            const sheets=files.map(name=>{
                const source=readFileSync(join(directory,name));
                revision.update(name).update(source);
                return {name,source};
            });
            const folder='assets/field/'+revision.digest('hex').slice(0,12)+'/';
            wildlifeDirectory='/'+folder;
            for(const {name,source} of sheets)this.emitFile({type:'asset',name,source,
                fileName:folder+name,originalFileName:'src/assets/first-pact/journey/'+name});
        },
        name:'journey-art-catalog',
        resolveId(id){if(id===registry)return '\0'+id;},
        load(id){
            if(id!=='\0'+registry)return;
            const names=readdirSync(directory,{withFileTypes:true})
                .filter(file=>file.isFile()&&file.name.endsWith('.webp'))
                .map(file=>file.name.slice(0,-5))
                .filter(name=>!name.startsWith('wild-')&&!retired.has(name)&&!name.startsWith('atlas.')&&!/^(estuary|orchard|quarry|pass)-(court|ground|joinery)$/.test(name)).sort();
            const urls=names.map((_,i)=>'art'+i);
            const imports=names.map((name,i)=>'import '+urls[i]+' from '+JSON.stringify('/src/assets/first-pact/journey/'+name+'.webp?url&no-inline')+';');
            // File URLs are resolved by Vite. Only the compact names ship in the lazy map chunk.
            return [...imports,PACKED_DATA_IMPORT,'export const wildlifeDirectory='+JSON.stringify(wildlifeDirectory)+';','const urls=['+urls.join(',')+'];',
                'const names='+packedDataExpression(JSON.stringify(names))+';',
                'export default Object.fromEntries(names.map((name,i)=>[name,urls[i]]));'].join('\n');
        },
    };
}
