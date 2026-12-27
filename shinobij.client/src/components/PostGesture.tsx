import { useContext, useEffect, useLayoutEffect, useRef } from 'react';
import { WorldPlayerPosition } from '../lib/world-player-position';
import type { Post } from '../lib/post-actions';
import excluded from '../../../shared/world-gesture-exclusions.json';

/** Progressive enhancement of a painted front pose. The original artwork
 * and click target stay mounted throughout loading, walking and turns. */
export function PostGesture(props: Post & { kind: string }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const position = useContext(WorldPlayerPosition);
    const latest = useRef(props);
    useLayoutEffect(() => { latest.current = props; });
    const { id, kind, closeUp } = props;
    useEffect(() => {
        const surface = canvas.current;
        if (!surface) return;
        const reduced = matchMedia('(prefers-reduced-motion: reduce)');
        let stop: (() => void) | undefined;
        let shown = false, loading = false;
        const sync = () => {
            if (!shown || reduced.matches) {
                stop?.();
                stop = undefined;
            } else if (!stop && !loading) {
                loading = true;
                void import('../lib/post-stage').then(async ({ preparePost }) => {
                    const start = await preparePost(surface, kind, latest, position);
                    if (shown && !reduced.matches) stop = start?.();
                }).catch(() => { /* Standing art remains usable offline. */ })
                    .finally(() => { loading = false; });
            }
        };
        const observer = new IntersectionObserver(entries => {
            shown = entries[entries.length - 1].isIntersecting;
            sync();
        });
        observer.observe(surface);
        reduced.addEventListener('change', sync);
        return () => {
            observer.disconnect();
            reduced.removeEventListener('change', sync);
            shown = false;
            stop?.();
        };
    }, [id, kind, closeUp, position]);
    return excluded.includes(kind) ? null : <canvas className="post-gesture" key={kind} ref={canvas} aria-hidden="true" />;
}
