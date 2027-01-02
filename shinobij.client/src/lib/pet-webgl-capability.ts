export function isSoftwareWebGLRenderer(rendererName: string): boolean {
    return /swiftshader|llvmpipe|software raster|microsoft basic render|lavapipe/.test(rendererName.toLowerCase());
}

export function supportsPetWebGl2(
    createCanvas?: () => HTMLCanvasElement,
): boolean {
    return petWebGlMode(createCanvas, false) !== null;
}

/** Use the same short-lived context for both decisions. The optional driver
 * string stays in the probe and unavailable diagnostics keep the default. */
export function petWebGlMode(
    createCanvas: () => HTMLCanvasElement = () => document.createElement("canvas"),
    checkRenderer = true,
): "default" | "software" | null {
    let canvas: HTMLCanvasElement | null = null;
    let context: WebGL2RenderingContext | null = null;
    try {
        canvas = createCanvas();
        context = canvas.getContext("webgl2", {
            alpha: true,
            antialias: true,
            powerPreference: "high-performance",
        });
        if (!context) return null;
        if (checkRenderer) {
            try {
                const ext = context.getExtension("WEBGL_debug_renderer_info");
                const name = context.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER);
                if (isSoftwareWebGLRenderer(String(name))) return "software";
            } catch { /* Some browsers withhold renderer information. */ }
        }
        return "default";
    } catch {
        return null;
    } finally {
        // A probe must not consume one of the device's limited live contexts.
        try { context?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* cleanup is best effort */ }
        if (canvas) {
            try { canvas.width = 1; canvas.height = 1; } catch { /* detached probe can be discarded */ }
        }
    }
}
