import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';

const expand = promisify(gunzip);
const modelPath = /^\/pet-models\/(?:warfront-lod\/)?(?:roster\/|showdown-v2\/)?[a-z0-9-]+\.glb$/;

// The fixed-name model URL stays the same for saved companions and for the
// embedded texture reader. Only the HTTP representation varies. An explicit
// gzip preference wins over a wildcard, including when its weight is zero.
function encoding(header = '') {
    const weights = new Map<string, number>();
    for (const item of header.toLowerCase().split(',')) {
        const [name, quality] = item.trim().split(/\s*;\s*q\s*=\s*/);
        weights.set(name, quality === undefined ? 1 : Number(quality));
    }
    const gzip = weights.get('gzip') ?? weights.get('x-gzip') ?? weights.get('*') ?? 0;
    const identity = weights.get('identity');
    if (gzip > 0 && gzip >= (identity ?? 0)) return 'gzip';
    return (identity ?? weights.get('*')) === 0 ? null : 'identity';
}

// Shared by the local production preview and the game server. Only the
// compiler's fixed directory structure is addressable. A plain development
// build or a missing model falls through to the normal static file handler.
export function petModelDelivery(directory: string) {
    return async (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => {
        const path = req.url?.split('?', 1)[0];
        if ((req.method !== 'GET' && req.method !== 'HEAD') || !path || !modelPath.test(path)) return next();

        try {
            const data = await readFile(join(directory, path.slice(1) + '.gz'));
            const format = encoding(req.headers['accept-encoding']);
            res.appendHeader('Vary', 'Accept-Encoding');
            if (!format) {
                res.statusCode = 406;
                res.end();
                return;
            }
            const body = format === 'gzip' ? data : await expand(data);
            if (format === 'gzip') res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Content-Type', 'model/gltf-binary');
            res.setHeader('Content-Length', body.length);
            res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
            res.end(req.method === 'HEAD' ? undefined : body);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') return next();
            next(error);
        }
    };
}
