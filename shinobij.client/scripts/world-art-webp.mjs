import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

// These are shipping files. Each has its own cacheable URL and the same pixel
// dimensions and alpha channel as the painting used to place scenery.
export function preparedWorldWebp(clientRoot, file, input) {
    const digest = createHash('sha256').update(input).digest('hex').slice(0, 16);
    return path.join(clientRoot, 'world-art-formats', file.replace(/\.avif$/, '.' + digest + '.webp'));
}

export function worldArtWebp(clientRoot, folder = 'sector-map') {
    const publicRoot = path.join(clientRoot, 'public');
    const cache = path.join(clientRoot, 'node_modules/.cache/world-art-webp');
    const options = {quality: 74, alphaQuality: 100, effort: 5};
    async function paintings() {
        return (await readdir(path.join(publicRoot, folder), {recursive: true}))
            .filter(name => name.endsWith('.avif'))
            .map(name => path.posix.join(folder, name.replaceAll('\\', '/')));
    }
    async function encode(file) {
        const input = await readFile(path.join(publicRoot, file));
        // A reviewed variant is keyed to its AVIF pixels' source file. Fresh
        // builds copy it directly; newly authored paintings use the local encoder.
        try { return await readFile(preparedWorldWebp(clientRoot, file, input)); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        const key = createHash('sha256').update(JSON.stringify(options)).update(sharp.versions.webp).update(input).digest('hex');
        const target = path.join(cache, key + '.webp');
        try { return await readFile(target); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        const output = await sharp(input).webp(options).toBuffer();
        await mkdir(cache, {recursive: true});
        const temp = target + '.' + randomUUID();
        try {
            await writeFile(temp, output);
            await rename(temp, target);
        } catch (error) {
            // Windows can refuse the rename while a simultaneous build reads
            // the file it just published. Only accept a complete matching entry.
            const cached = await readFile(target).catch(() => undefined);
            if (!cached?.equals(output)) throw error;
        } finally { await rm(temp, {force: true}); }
        return output;
    }
    return {
        name: 'world-art-webp',
        async generateBundle() {
            for (const file of await paintings()) {
                this.emitFile({type: 'asset', fileName: file + '.webp', source: await encode(file)});
            }
        },
        async configureServer(server) {
            const files = new Set(await paintings());
            const relative = filename => path.relative(publicRoot, filename).replaceAll('\\', '/');
            server.watcher.on('add', filename => {
                const file = relative(filename);
                if (file.startsWith(folder + '/') && file.endsWith('.avif')) files.add(file);
            });
            server.watcher.on('unlink', filename => files.delete(relative(filename)));
            server.middlewares.use(async (req, res, next) => {
                const pathname = req.url?.split('?')[0] ?? '';
                const file = pathname.slice(1, -5);
                if (!pathname.endsWith('.avif.webp') || !files.has(file)) return next();
                try {
                    const data = await encode(file);
                    res.setHeader('Content-Type', 'image/webp');
                    res.end(req.method === 'HEAD' ? undefined : data);
                } catch (error) { next(error); }
            });
        },
    };
}
