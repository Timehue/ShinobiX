import { resolve } from "node:path";
import { createRequire } from "node:module";

// Vite can retire its config runner before the first model request. Resolve
// this synchronous module graph with Node so it stays available after startup
// and keeps its own source directory when a config is bundled.
export async function paintDelivery(client) {
    const load = createRequire(resolve(client, "package.json"));
    return load("./scripts/painted-companions/delivery.mjs");
}

export function companionAssets(client) {
    return async (request, response, next) => {
        const pathname = request.url?.split("?", 1)[0];
        if (!pathname?.startsWith("/pet-models/") || !pathname.endsWith(".glb") ||
            (request.method !== "GET" && request.method !== "HEAD")) return next();
        try {
            const { loadCompanion } = await paintDelivery(client);
            const bytes = await loadCompanion(pathname.slice(1));
            if (!bytes) return next();
            response.setHeader("Content-Type", "model/gltf-binary");
            response.setHeader("Content-Length", bytes.length);
            response.setHeader("Cache-Control", "no-cache");
            response.end(request.method === "HEAD" ? undefined : bytes);
        } catch (error) {
            next(error);
        }
    };
}
