import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir,readFile,writeFile,readdir,unlink,rmdir} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import sharp from 'sharp';

// Keep the native painting outside the client directory. The client ships a tiny preview
// plus two independently addressable resolutions. Running the same bake twice is idempotent.
const [name,source,tileCount,lowDensity='64']=process.argv.slice(2);
if(!/^[a-z][a-z0-9-]+$/.test(name)||!(Number(tileCount)>0)||!(Number(lowDensity)>0))throw Error('Use a plate name, native source file and width in world tiles.');
const root=resolve('shinobij.client'),art=join(root,'src/assets/first-pact/journey',name+'.webp');
if(resolve(source)===art)throw Error('Keep the original painting outside the delivery path.');
const indexFile=join(root,'src/screens/first-pact/journey-plate-index.json');
const index:Record<string,[string,number,number,number,number]>=existsSync(indexFile)?JSON.parse(await readFile(indexFile,'utf8')):{};
const {width,height}=await sharp(source).metadata();
const lowWidth=Math.min(width,Number(lowDensity)*Number(tileCount)),lowHeight=Math.round(height*lowWidth/width);
const layers=[[lowWidth,lowHeight],[width,height]];
const hash=createHash('sha256'),files=new Map<string,Buffer>();
for(const [tier,[w,h]] of layers.entries()){
    const {data,info}=await sharp(source).ensureAlpha().resize(w,h).raw().toBuffer({resolveWithObject:true});
    const cols=Math.ceil(w/1024),rows=Math.ceil(h/1024);
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
        const left=Math.floor(x*w/cols),top=Math.floor(y*h/rows);
        const image=await sharp(data,{raw:info}).extract({left,top,width:Math.floor((x+1)*w/cols)-left,height:Math.floor((y+1)*h/rows)-top})
            .webp({quality:tier?76:74,alphaQuality:91,effort:6}).toBuffer();
        const file=tier+'-'+x+'-'+y+'.webp';files.set(file,image);hash.update(file).update(image);
    }
}
const version=hash.digest('hex').slice(0,12),parent=join(root,'public/scenes/first-pact/plates',name);
await mkdir(join(parent,version),{recursive:true});
for(const [file,data] of files)await writeFile(join(parent,version,file),data);
await sharp(source).resize(Math.round(Number(tileCount)*14)).webp({quality:64,alphaQuality:87}).toFile(art);
const old=index[name]?.[0];index[name]=[version,lowWidth,lowHeight,width,height];
await mkdir(dirname(indexFile),{recursive:true});await writeFile(indexFile,JSON.stringify(Object.fromEntries(Object.entries(index).sort()),null,2)+'\n');
if(old&&old!==version&&/^[a-f0-9]{12}$/.test(old)){
    const previous=join(parent,old);
    if(existsSync(previous)){
        for(const file of await readdir(previous))if(/^[01]-\d+-\d+\.webp$/.test(file))await unlink(join(previous,file));
        await rmdir(previous);
    }
}
console.log(name,version,files.size+' tiles',Array.from(files.values()).reduce((n,b)=>n+b.length,0)+' B');
