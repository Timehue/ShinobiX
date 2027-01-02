import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { petModelDelivery } from '../../api/_pet-model-delivery.ts';
const root = resolve(import.meta.dirname, '../dist');
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.glb':'model/gltf-binary', '.png':'image/png', '.webp':'image/webp', '.svg':'image/svg+xml', '.woff2':'font/woff2' };
const models = petModelDelivery(root);
async function serveFile(request, response) {
    try {
        const path = resolve(root, `.${decodeURIComponent(new URL(request.url, 'http://localhost').pathname)}`);
        if (!path.startsWith(`${root}${sep}`)) { response.writeHead(403).end(); return; }
        const data = await readFile(path);
        response.writeHead(200, {'Content-Type':types[extname(path)] ?? 'application/octet-stream', 'Cache-Control':'no-store'}).end(data);
    } catch { response.writeHead(404).end(); }
}
http.createServer((request, response) => {
    void models(request, response, error => {
        if (error) response.writeHead(500).end();
        else void serveFile(request, response);
    });
}).listen(5200, '127.0.0.1', () => console.log('Local built combat preview: http://127.0.0.1:5200/showdownpreview.html'));
