import {createHash} from 'node:crypto';
import {readdirSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {journeyMapWebp} from '../../api/_journey-map-webp.ts';
import type {Plugin} from 'vite';
import {packedDataExpression,PACKED_DATA_IMPORT} from './packed-world-data.mjs';

const registry='virtual:journey-art-catalog';
// Retired scenery and regional studies stay in source until a location earns its place.
// The four regional ground sheets and the cave tiles earned theirs: they paint the byways.
const retired=new Set(['atlas','travelers','landmarks','maple','floodbell-market','hawk-perch',
    'home-bank','slipway','slipway-house','room','tournament-lobby','siv-kitchen','west-shaft','rescue-skiff',
    'letter-steps','gull-rock','rag-mill','sheet-loft','cart-yard','shepherd-steps','fry-pools','signal-notch','signal-notch-cut','skiff-gunwale']);

export function journeyArtCatalog(client:string):Plugin{
    const directory=join(client,'src/assets/first-pact/journey');
    let wildlifeDirectory='/src/assets/first-pact/journey/';
    let production=false;
    let scenery:Array<[name:string,file:string]>=[];
    return {
        configResolved(config){production=config.command==='build';},
        buildStart(){
            if(!production)return;
            const files=readdirSync(directory).filter(name=>/^wild-[a-z0-9-]+\.webp$/.test(name)).sort();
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
            // Keep each painted prop independently cacheable. Ship the small name/hash
            // index once instead of repeating every name inside a second table of URLs.
            const emitted=new Set<string>();
            // The infirmary is also a CSS background. Let Vite resolve both references
            // to its normal hashed URL so the browser reuses the same response.
            scenery=sceneryNames().filter(name=>name!=='lowbank-infirmary').map(name=>{
                const filename=name+'.webp',source=readFileSync(join(directory,filename));
                const digest=createHash('sha256').update(source).digest('hex');
                const file=digest.slice(0,12);
                if(emitted.has(digest))return [name,file];
                emitted.add(digest);
                this.emitFile({type:'asset',name:filename,source,fileName:'assets/field/scenery/'+file+'.webp',
                    originalFileName:'src/assets/first-pact/journey/'+filename});
                return [name,file];
            });
        },
        generateBundle(_options,bundle){
            // Every reviewed source name needs a manifest entry, including
            // aliases for paintings with identical pixels.
            for(const [name,file] of scenery){
                const asset=bundle['assets/field/scenery/'+file+'.webp'];
                if(asset?.type!=='asset')throw new Error('Missing journey scenery: '+name);
                const source='src/assets/first-pact/journey/'+name+'.webp';
                if(!asset.originalFileNames.includes(source))asset.originalFileNames=[...asset.originalFileNames,source];
            }
        },
        name:'journey-art-catalog',
        configureServer(server){
            server.middlewares.use(journeyMapWebp(join(client,'public')));
        },
        configurePreviewServer(server){
            server.middlewares.use(journeyMapWebp(resolve(server.config.root,server.config.build.outDir)));
        },
        resolveId(id){if(id===registry)return '\0'+id;},
        load(id){
            if(id!=='\0'+registry)return;
            if(production)return [PACKED_DATA_IMPORT,"import infirmary from '/src/assets/first-pact/journey/lowbank-infirmary.webp?url&no-inline';",
                'export const wildlifeDirectory='+JSON.stringify(wildlifeDirectory)+';',
                'const scenery='+packedDataExpression(JSON.stringify(scenery))+';',
                "export default Object.fromEntries([['lowbank-infirmary',infirmary],...scenery.map(([name,file])=>[name,'/assets/field/scenery/'+file+'.webp'])]);"].join('\n');
            const names=sceneryNames();
            const urls=names.map((_,i)=>'art'+i);
            const imports=names.map((name,i)=>'import '+urls[i]+' from '+JSON.stringify('/src/assets/first-pact/journey/'+name+'.webp?url&no-inline')+';');
            // File URLs are resolved by Vite. Only the compact names ship in the lazy map chunk.
            return [...imports,PACKED_DATA_IMPORT,'export const wildlifeDirectory='+JSON.stringify(wildlifeDirectory)+';','const urls=['+urls.join(',')+'];',
                'const names='+packedDataExpression(JSON.stringify(names))+';',
                'export default Object.fromEntries(names.map((name,i)=>[name,urls[i]]));'].join('\n');
        },
    };
    function sceneryNames(){
        return readdirSync(directory,{withFileTypes:true})
            .filter(file=>file.isFile()&&file.name.endsWith('.webp'))
            .map(file=>file.name.slice(0,-5))
            .filter(name=>!name.startsWith('wild-')&&!retired.has(name)&&!name.startsWith('atlas.')&&!/^(estuary|orchard|quarry|pass)-(court|joinery)$/.test(name)).sort();
    }
}
