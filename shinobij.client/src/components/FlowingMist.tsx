import { useEffect, useRef } from 'react';
import { valleyMist } from '../lib/valley-mist';

/** A soft, low-resolution atmospheric layer, independent of device pixel ratio. */
export function FlowingMist({ moonshadow = false }: { moonshadow?: boolean }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = ref.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
        const compact = navigator.hardwareConcurrency <= 4;
        const root = document.documentElement;
        let frame = 0, last = 0, elapsed = 0;
        let visible = false, resized = true;
        let image: ImageData;
        let paint: ReturnType<typeof valleyMist>;
        const still = () => reduced.matches || root.classList.contains('lite-fx');
        const draw = (now: number) => {
            if (resized) {
                const w = canvas.clientWidth, h = canvas.clientHeight;
                if (!w || !h) return;
                const layout = getComputedStyle(canvas).getPropertyValue('--mist-view').trim();
                const view = moonshadow ? 'moonshadow' : layout === 'portrait' || layout === 'panorama' ? layout : 'ridge';
                const scale = Math.min(.65, Math.sqrt((compact ? 31000 : 86000) / (w * h)));
                canvas.width = Math.max(1, Math.round(w * scale));
                canvas.height = Math.max(1, Math.round(h * scale));
                image = ctx.createImageData(canvas.width, canvas.height);
                paint = valleyMist(view, image.width, image.height);
                resized = false;
            }
            if (!last || now - last >= (compact ? 61 : 39)) {
                if (last) elapsed += Math.min(now - last, 100) / 1000;
                last = now;
                paint(image.data, elapsed);
                ctx.putImageData(image, 0, 0);
            }
            if (!still()) frame = requestAnimationFrame(draw);
        };
        function sync() {
            cancelAnimationFrame(frame);
            last = 0;
            if (visible && !document.hidden) frame = requestAnimationFrame(draw);
        }
        const intersection = new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            sync();
        });
        const size = new ResizeObserver(() => { resized = true; sync(); });
        const quality = new MutationObserver(sync);
        quality.observe(root, { attributes: true, attributeFilter: ['class'] });
        intersection.observe(canvas);
        size.observe(canvas);
        reduced.addEventListener('change', sync);
        document.addEventListener('visibilitychange', sync);
        return () => {
            cancelAnimationFrame(frame);
            intersection.disconnect();
            size.disconnect();
            quality.disconnect();
            reduced.removeEventListener('change', sync);
            document.removeEventListener('visibilitychange', sync);
        };
    }, [moonshadow]);
    return <canvas ref={ref} aria-hidden="true" className="flowing-mist"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />;
}
