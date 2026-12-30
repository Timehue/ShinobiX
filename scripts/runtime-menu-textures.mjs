import sharp from 'sharp';

// These public URLs are also used at full size. Keep pixel dimensions, sprite
// cell boundaries and exact transparency. The editable originals live in public/.
export const menuTextures = [
    ...['court', 'frostfang', 'moonshadow', 'stormveil'].map(name => ({
        file: `residence/${name}.webp`, quality: 83,
    })),
    ...['practice', 'reactions', 'starter-one-step-v1', 'starter-one-idle-v1', 'starter-one-walk-v1'].map(name => ({
        file: `residence/${name}.webp`, quality: 88,
    })),
    ...['amber', 'amethyst', 'azure', 'crimson', 'emerald', 'inferno', 'prismatic', 'rose', 'tidal', 'verdant', 'void']
        .map(name => ({ file: `items/item-collar-${name}-v1.webp`, quality: 88 })),
];

export async function menuTextureForDelivery(source, quality) {
    const image = sharp(source);
    const metadata = await image.metadata();
    if (metadata.format !== 'webp' || (metadata.pages ?? 1) > 1) return source;
    const output = await image.webp({ quality, alphaQuality: 100, smartSubsample: true, effort: 6 }).toBuffer();
    return output.length < source.length ? output : source;
}
