/*
 * Shared-image upload / compression / publish helpers.
 *
 * Pure browser-side utilities for turning a user-picked file into a (optionally
 * compressed) data URL and publishing an assigned image to the shared KV store
 * via /api/images. None of these depend on App component state.
 *
 *   • compressDataUrl     — downscale + re-encode (WebP, JPEG fallback)
 *   • isAnimatedImageFile — GIF / APNG / animated-WebP detection
 *   • readImageFile       — file → data URL, skipping compression for animated
 *   • publishSharedImage  — POST an image to /api/images + bust the session cache
 *
 * Extracted from App.tsx. compressDataUrl + publishSharedImage are re-exported
 * from App.tsx for the existing "../App" import sites (components/AiImagePrompt,
 * components/KenneyAtlasPicker).
 */

import { ANIMATED_MAX_MB } from "../constants/game";

/** Restrict image sinks to raster data, our image API, or HTTP(S) URLs. */
export function safeImageSource(value: string): string {
    const source = String(value ?? '').trim();
    if (!source) return '';
    if (/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i.test(source)) return source;
    if (/^\/api\/img(?:\/|\?|$)/.test(source)) return source;
    try {
        const parsed = new URL(source);
        if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password) {
            return parsed.href;
        }
    } catch {
        // Relative and malformed URLs are rejected.
    }
    return '';
}

// Decode the selected image once. A browser that cannot open the file must
// not replace a working portrait with unreadable bytes.
function decodeImage(source: string): Promise<HTMLImageElement | null> {
    return new Promise(resolve => {
        const image = new Image();
        image.onload = () => resolve(image.width && image.height ? image : null);
        image.onerror = image.onabort = () => resolve(null);
        image.src = source;
    });
}

function encodeStill(image: HTMLImageElement, original: string, maxPx: number, quality: number): string {
    try {
        const scale = Math.min(1, maxPx / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) return original;
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const webp = canvas.toDataURL("image/webp", quality);
        const encoded = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", quality);
        return encoded.startsWith("data:image/") ? encoded : original;
    } catch {
        return original;
    }
}

export async function compressDataUrl(dataUrl: string, maxPx = 512, quality = 0.82): Promise<string> {
    const image = await decodeImage(dataUrl);
    return image ? encodeStill(image, dataUrl, maxPx, quality) : dataUrl;
}

// Hard size ceiling (KB) for a single still image once it's published / saved.
// compactImage guarantees the returned data URL stays under this so a busy
// 512px image can't bloat shared storage or the polled game-state payload. The
// server still backstops at MAX_IMAGE_BYTES (~2 MB) in api/images.ts.
export const COMPACT_IMAGE_MAX_KB = 200;

// Approximate the decoded byte size of a base64 data URL without allocating it
// (base64 → bytes is ~3/4, minus padding). Good enough to drive the size loop.
function dataUrlApproxBytes(dataUrl: string): number {
    const comma = dataUrl.indexOf(',');
    const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
    const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

/**
 * Re-encode a still image down to a hard size ceiling. Compresses at maxPx,
 * then — only if the output is still over maxKB — steps quality down and
 * finally dimension down until it fits (returning the smallest result found).
 *
 * Only touches inline `data:image` URLs. Reference URLs (`/api/img`, http(s))
 * are already-stored or remote and are returned untouched — re-encoding a
 * remote URL would taint the canvas and throw. Animated GIFs are passed through
 * (canvas flattens them to one frame); callers cap those via ANIMATED_MAX_MB
 * instead. This is the single funnel every upload/AI-image path should use so
 * no screen can publish a huge file.
 */
export async function compactImage(dataUrl: string, maxPx = 512, maxKB = COMPACT_IMAGE_MAX_KB): Promise<string> {
    if (!dataUrl || !dataUrl.startsWith('data:image')) return dataUrl;
    // Animated GIF — re-encoding would drop every frame after the first.
    if (/^data:image\/gif/i.test(dataUrl)) return dataUrl;
    const image = await decodeImage(dataUrl);
    return image ? compactStill(image, dataUrl, maxPx, maxKB) : dataUrl;
}

function compactStill(image: HTMLImageElement, dataUrl: string, maxPx: number, maxKB: number): string {
    const maxBytes = maxKB * 1024;
    let best = encodeStill(image, dataUrl, maxPx, 0.82);
    if (dataUrlApproxBytes(best) <= maxBytes) return best;
    // Drop quality at the same dimension first (cheapest visual cost).
    for (const quality of [0.7, 0.6, 0.5]) {
        const next = encodeStill(image, dataUrl, maxPx, quality);
        if (dataUrlApproxBytes(next) < dataUrlApproxBytes(best)) best = next;
        if (dataUrlApproxBytes(best) <= maxBytes) return best;
    }
    // Still too big — shrink the dimension and retry the quality ladder.
    for (const px of [384, 256]) {
        if (px >= maxPx) continue;
        for (const quality of [0.7, 0.6, 0.5]) {
            const next = encodeStill(image, dataUrl, px, quality);
            if (dataUrlApproxBytes(next) < dataUrlApproxBytes(best)) best = next;
            if (dataUrlApproxBytes(best) <= maxBytes) return best;
        }
    }
    return best; // smallest achievable; the server cap is the final backstop
}

// Module-level — callable from any component without prop drilling
// Mirror of api/images.ts KNOWN_PREFIXES so the client can figure out which
// category an image lives in without a round-trip. Used for sessionStorage
// cache invalidation on publish.
const CLIENT_KNOWN_PREFIXES: Record<string, string> = {
    avatar: 'avatar', pet: 'pet', jutsu: 'jutsu', item: 'item',
    card: 'card', event: 'event', bloodline: 'bloodline',
    vn: 'event', ai: 'ai', shrine: 'shrine', landmark: 'landmark',
    // Pet battle-art slots (petbody/petsheet/petlayers) ride the 'pet'
    // category — keep in sync with api/images.ts KNOWN_PREFIXES.
    petbody: 'pet', petsheet: 'pet', petlayers: 'pet', petcard: 'pet',
};
function categoryFromImageKey(id: string): string {
    const prefix = id.split(':')[0];
    // Own keys only, as on the server: `constructor:x` is misc, not an inherited member.
    return Object.hasOwn(CLIENT_KNOWN_PREFIXES, prefix) ? CLIENT_KNOWN_PREFIXES[prefix] : 'misc';
}

export async function publishSharedImage(id: string, img: string, signal?: AbortSignal): Promise<boolean> {
    if (!img) return false;
    return writeSharedImage(id, img, signal);
}

/** Explicit removal; saving an empty field must not delete an unloaded image. */
export async function deleteSharedImage(id: string, signal?: AbortSignal): Promise<boolean> {
    return writeSharedImage(id, '', signal);
}

async function writeSharedImage(id: string, img: string, signal?: AbortSignal): Promise<boolean> {
    if (!id || signal?.aborted) return false;
    // Phase 2 (image-as-files): a "/api/img" value is the per-image REFERENCE URL
    // the client now hydrates into image fields — not image content. Some flows
    // (e.g. bloodline / event re-save) pass a field value straight back here; for
    // a hydrated URL that's a no-op (the image is already stored), and POSTing the
    // URL as content would just earn a 400. Treat it as an already-published
    // success and skip the round-trip.
    if (img && img.startsWith('/api/img')) return true;
    try {
        const res = await fetch('/api/images', {
            method: img ? 'POST' : 'DELETE', signal,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(img ? { id, image: img } : { id }),
        });
        if (!res.ok) throw new Error(`Image publish failed: ${res.status}`);
        // Bust the per-category sessionStorage cache so a page reload fetches
        // fresh from KV instead of hydrating the pre-publish snapshot. Without
        // this, the 10-minute IMG_CACHE_TTL would mask new assignments for
        // up to 10 minutes after a publish.
        try {
            const cat = categoryFromImageKey(id);
            sessionStorage.removeItem(`imgcat:${cat}`);
        } catch { /* sessionStorage unavailable — ignore */ }
        return true;
    } catch (error) {
        console.warn(`Could not save shared image ${id}:`, error);
        return false;
    }
}

// Cap animated uploads tighter than still uploads — canvas compression
// doesn't apply, so the raw bytes hit storage as-is. The server-side
// validator in /api/images caps the data URL at 3,000,000 chars
// (≈ 2.15 MB raw after base64 overhead), so picking 2 MB here gives a
// friendly client-side error before the upload, instead of a silent
// HTTP 400 from the server. ANIMATED_MAX_MB lives in ./constants/game.

/**
 * Detect whether an upload contains animation. Canvas re-encoding flattens
 * everything to a single frame, so we skip compressDataUrl for these formats
 * and pass the original bytes through to preserve movement.
 *
 * Detection is by MIME, file extension, AND file signature/chunk inspection,
 * because MIME alone is unreliable:
 *   GIF   → any GIF (signature "GIF8"); animated is the common case and a
 *           still GIF renders fine raw.
 *   APNG  → browsers may report APNG as "image/png" or "image/apng".
 *           Animated PNGs carry an "acTL" chunk before the first IDAT — scan
 *           for it (a plain still PNG has none).
 *   WebP  → animated WebP has an "ANIM" chunk and/or a "VP8X" chunk whose flags
 *           byte sets the animation bit (0x02).
 * Follow the chunk lengths so text or compressed pixels cannot impersonate
 * a marker. Skip long metadata blocks without reading the whole upload.
 */
export async function isAnimatedImageFile(file: File): Promise<boolean> {
    if (file.type === "image/gif" || /\.gif$/i.test(file.name)) return true;
    try {
        let start = 0;
        const block = () => file.slice(start, start + 16_384).arrayBuffer();
        let bytes = new DataView(await block());
        const at = (i: number, marker: string) => {
            if (i + marker.length > bytes.byteLength) return false;
            for (let j = 0; j < marker.length; j++) if (bytes.getUint8(i + j) !== marker.charCodeAt(j)) return false;
            return true;
        };
        if (at(0, "GIF8")) return true;
        const png = at(0, "\x89PNG\r\n\x1a\n");
        if (!png && !(at(0, "RIFF") && at(8, "WEBP"))) return false;
        for (let offset = png ? 8 : 12; offset + 8 <= file.size;) {
            if (offset + 9 > start + bytes.byteLength) {
                start = offset;
                bytes = new DataView(await block());
            }
            const i = offset - start;
            const size = bytes.getUint32(png ? i : i + 4, !png);
            // PNG includes a CRC. RIFF chunks are word-aligned.
            offset += size + (png ? 12 : 8 + (size & 1));
            if (offset > file.size) return false;
            if (png) {
                if (at(i + 4, "acTL")) return size === 8;
                if (at(i + 4, "IDAT") || at(i + 4, "IEND")) return false;
            } else {
                if (at(i, "ANIM") || (at(i, "VP8X") && size >= 1 && (bytes.getUint8(i + 8) & 2))) return true;
                if (at(i, "VP8 ") || at(i, "VP8L")) return false;
            }
        }
        return false;
    } catch {
        return file.type === "image/apng" || /\.apng$/i.test(file.name);
    }
}

/** APNG is a PNG stream. Use the image service's PNG type without re-encoding any frames. */
export function imageFileDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reader.onabort = () => reject(new Error("The image could not be read."));
        reader.readAsDataURL(file.type === "image/apng" ? file.slice(0, file.size, "image/png") : file);
    });
}

async function prepareRasterImage(dataUrl: string, maxPx: number, animated = false): Promise<string> {
    const image = dataUrl && await decodeImage(dataUrl);
    if (!image) throw new Error("The image could not be read. Please try again.");
    const result = animated ? dataUrl : compactStill(image, dataUrl, maxPx, COMPACT_IMAGE_MAX_KB);
    if (!safeImageSource(result)) throw new Error("Choose a PNG, JPEG, WebP, GIF or AVIF image.");
    return result;
}

export async function prepareGeneratedImage(value: unknown, maxPx: number): Promise<string> {
    if (typeof value !== "string" || !value.startsWith("data:image/") || !safeImageSource(value)) {
        throw new Error("The generator did not return an image.");
    }
    return prepareRasterImage(value, maxPx);
}

export async function prepareImageFile(file: File, maxPx = 512, maxSizeMb = 25): Promise<string> {
    if (!file.type.startsWith("image/")) throw new Error("Please upload an image file.");
    const animated = await isAnimatedImageFile(file);
    const effectiveCap = animated ? ANIMATED_MAX_MB : maxSizeMb;
    if (file.size > effectiveCap * 1024 * 1024) {
        throw new Error(animated
            ? `Animated images must be under ${ANIMATED_MAX_MB} MB so animation is preserved (we can't compress without flattening it). Yours is ${(file.size / 1024 / 1024).toFixed(1)} MB.`
            : `Please upload an image under ${maxSizeMb} MB.`);
    }
    return prepareRasterImage(await imageFileDataUrl(file), maxPx, animated);
}

export function readImageFile(file: File, onLoad: (image: string) => void, maxSizeMb = 25) {
    void prepareImageFile(file, 512, maxSizeMb).then(onLoad, error => {
        alert(error instanceof Error ? error.message : "The image could not be read.");
    });
}
