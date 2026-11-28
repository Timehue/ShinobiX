import sharp from 'sharp';

const [sheet,out]=process.argv.slice(2);
// The upper rail is taller than the waiting bench. Keep their aspect ratios
// in the scene placements while packing the painted faces into sprite cells.
const cells=[
    [0,0,527,578],[528,0,516,578],[1051,0,485,578],
    [0,594,526,430],[543,578,456,446],[1007,594,529,430],
];
const tile=320,faces=[];
for(const [i,[left,top,width,height]] of cells.entries()){
    const region=await sharp(sheet).extract({left,top,width,height}).png().toBuffer();
    const clipped=await sharp(region).trim({threshold:12}).png().toBuffer();
    const image=await sharp(clipped).resize(tile,tile,{fit:'fill'}).png().toBuffer();
    faces.push({input:image,left:(i%4)*tile,top:Math.floor(i/4)*tile});
}
await sharp({create:{width:tile*4,height:tile*4,channels:4,background:'#00000000'}})
    .composite(faces).webp({quality:82,alphaQuality:94,effort:6}).toFile(out);
