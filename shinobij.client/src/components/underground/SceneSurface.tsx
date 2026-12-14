import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { sceneWindow, type Camera } from './projection';
import type { buildArchitecture } from './architecture';
import { fittingsURL, type RiftCourt, type SceneTheme } from './finishes';
import { drawArchitecture, type Tide } from './masonry';
import current from './river-light.svg';

type Props = {
    camera: Camera;
    theme: SceneTheme;
    court?: RiftCourt;
    tide: Tide;
    floor: number;
    layout: ReturnType<typeof buildArchitecture>;
};

function useImage(src?: string) {
    const [data, setData] = useState<HTMLImageElement | null>(null);
    useEffect(() => {
        if (!src) return;
        const image = new Image();
        image.onload = () => setData(image);
        image.src = src;
        return () => { image.onload = null; };
    }, [src]);
    return data;
}

/** Repaint only if the physical floor changes, including the sight boundary.
 * A walking character, party poll or fissure tick can reuse the same pixels. */
export const SceneSurface = memo(function SceneSurface({ camera, theme, floor, layout, tide, court }: Props) {
    const ref = useRef<HTMLCanvasElement>(null);
    const last = useRef('');
    const atlas = useImage('/underground/prison-cell-v1.webp');
    const fittings = useImage(theme === 'prison' ? undefined : fittingsURL);
    const river = useImage(theme === 'prison' ? current : undefined);
    const { tile, w, h } = camera;
    useLayoutEffect(() => {
        // Zoom moves the actors and walls together. Animating from the old
        // translation at the new scale would sweep past empty space.
        for (const motion of ref.current?.parentElement?.getAnimations() ?? []) {
            if ('transitionProperty' in motion && motion.transitionProperty === 'transform') motion.finish();
        }
    }, [tile]);
    const { left, top, width, height } = sceneWindow(camera);
    const scale = Math.min(tile * Math.max(1.16, window.devicePixelRatio || 1),
        4096 / Math.max(width, height), Math.sqrt(3_200_000 / (width * height)));
    const modules = useRef(new Map<string, HTMLCanvasElement>());
    useLayoutEffect(() => { modules.current.clear(); }, [scale, atlas, theme, court, floor, fittings]);
    useLayoutEffect(() => {
        const canvas = ref.current;
        if (!canvas || !w || !h) return;
        const key = [left, top, width, height, scale, !!atlas, !!river, !!fittings, tide, theme, court?.motif, floor, layout.signature].join('/');
        if (last.current === key) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const cols = Math.round(width * scale), rows = Math.round(height * scale);
        if (canvas.width !== cols || canvas.height !== rows) {
            canvas.width = cols;
            canvas.height = rows;
        } else {
            ctx.resetTransform();
            ctx.clearRect(0, 0, cols, rows);
        }
        drawArchitecture(ctx, atlas, layout, { left, top, width, height }, scale, floor, tide, river, fittings, modules.current, theme, court);
        last.current = key;
    }, [left, top, width, height, w, h, scale, atlas, river, fittings, tide, theme, court, layout, floor]);
    return <canvas ref={ref} aria-hidden="true"
        className={`underground-terrain scene-surface${theme === 'prison' ? ' prison-terrain' : ''}`}
        style={{ left: left * tile, top: top * tile, width: width * tile, height: height * tile }}
        data-fittings={fittings && theme !== 'prison' ? 'ready' : undefined} data-depth={floor} data-theme={theme} data-court={court?.motif} data-material={atlas ? 'slate' : 'base'} data-rooms={layout.chambers.size}
        data-doors={layout.edges.filter(e => e.role === 'gate').length} data-bars={layout.edges.filter(e => e.role === 'bars').length} />;
});
