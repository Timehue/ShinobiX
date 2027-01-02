import { readdirSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';

// A browser without AVIF selects the WebP address in the picture element.
// Encode only shipped paintings, at their native dimensions, on first use.
export function journeyMapWebp(root: string) {
    const dir = join(root, 'first-pact-plates');
    const files = new Map<string, string>();
    try {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.isFile() && /^[a-z0-9-]+\.avif$/.test(entry.name)) {
                files.set('/first-pact-plates/' + entry.name + '.webp', join(dir, entry.name));
            }
        }
    } catch (error) {
        // A minimal server fixture may not have a map directory.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }

    // Keep decoded images out of memory between requests. Share cold requests
    // and serialize decoding so a busy village cannot start many decoders.
    const pending = new Map<string, Promise<Buffer>>();
    const cache = new Map<string, Buffer>();
    const maxBytes = 16 * 1024 * 1024;
    let bytes = 0;
    let queue = Promise.resolve();
    function painting(file: string) {
        const hit = cache.get(file);
        if (hit) {
            cache.delete(file);
            cache.set(file, hit);
            return hit;
        }
        const current = pending.get(file);
        if (current) return current;
        if (pending.size >= 16) return null;
        const task = queue.then(async () => {
            const { default: sharp } = await import('sharp');
            const data = await sharp(file).webp({ quality: 78, alphaQuality: 100, effort: 2 }).toBuffer();
            if (data.length <= maxBytes) {
                while (bytes + data.length > maxBytes) {
                    const oldest = cache.keys().next().value!;
                    bytes -= cache.get(oldest)!.length;
                    cache.delete(oldest);
                }
                cache.set(file, data);
                bytes += data.length;
            }
            return data;
        }).finally(() => pending.delete(file));
        pending.set(file, task);
        queue = task.then(() => {}, () => {});
        return task;
    }

    return function serve(req: IncomingMessage, res: ServerResponse, next: () => void) {
        const url = req.url;
        if (!url?.startsWith('/first-pact-plates/') || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
        const file = files.get(url.split('?', 1)[0]);
        if (!file) return next();
        const result = painting(file);
        if (!result) {
            res.writeHead(503, { 'Cache-Control': 'no-store', 'Retry-After': '1' });
            res.end();
            return;
        }
        void Promise.resolve(result).then(data => {
            if (res.destroyed) return;
            res.writeHead(200, {
                'Content-Type': 'image/webp',
                'Content-Length': data.length,
                'Cache-Control': 'public, max-age=604800, stale-while-revalidate=86400',
            });
            res.end(req.method === 'HEAD' ? undefined : data);
        }, () => {
            if (res.destroyed) return;
            res.writeHead(503, { 'Cache-Control': 'no-store' });
            res.end();
        });
    };
}
