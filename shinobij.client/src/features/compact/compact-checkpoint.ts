import { SESSION_EXPIRED_EVENT } from '../../authFetch';
import { isCompactClan } from '../../../../shared/compact-hideouts';
import { compactCutoff, compactCycleOf, type CompactCheckpoint } from '../../../../shared/compact-world';
import { fetchCompactCheckpoint } from './compact-client';

// One read on entry and one at the known handover. A failure must neither
// leave yesterday's watch on screen nor require the player to leave the road.
export function watchCompactCheckpoint(name: string, show: (watch: CompactCheckpoint | null) => void) {
    let timer: ReturnType<typeof setTimeout>;
    let pending: AbortController | undefined;
    let nextAt = 0;
    let displayed = false;
    let suspended = false;
    let lastCycle = -1;
    let backoff = 2_000;

    function pause() {
        clearTimeout(timer);
        pending?.abort();
        pending = undefined;
    }
    function hide() { suspended = true; pause(); }
    function resume() { suspended = false; wake(); }
    function stop() {
        pause();
        document.removeEventListener('visibilitychange', wake);
        window.removeEventListener('pagehide', hide);
        window.removeEventListener('pageshow', resume);
        window.removeEventListener(SESSION_EXPIRED_EVENT, retire);
    }
    function retire() {
        stop();
        show(null);
    }
    function retry(after = 0) {
        pause();
        const delay = Math.max(backoff, after);
        backoff = Math.min(backoff * 2, 60_000);
        nextAt = Date.now() + delay;
        timer = setTimeout(wake, delay);
    }
    function wake() {
        if (suspended || document.hidden) { pause(); return; }
        if (pending) return;
        clearTimeout(timer);
        const start = Date.now();
        if (nextAt > start) {
            timer = setTimeout(wake, nextAt - start);
            return;
        }
        if (displayed) {
            displayed = false;
            show(null);
        }
        const request = new AbortController();
        pending = request;
        // The deadline schedules a retry itself. Even a transport that ignores
        // abort or stalls reading the body cannot own the next request's timer.
        timer = setTimeout(retry, 8_000);
        void fetchCompactCheckpoint(name, request.signal).then(result => {
            if (request.signal.aborted) return;
            if (!result || typeof result !== 'object') return retire();
            if ('retryIn' in result) return retry(result.retryIn);
            if (!isCompactClan(result.ruler) || !Number.isFinite(result.serverNow) || result.cycle !== compactCycleOf(result.serverNow)) return retire();
            // Use the server's remaining time, conservatively charging the
            // round trip. Once a cycle has expired, never paint it again.
            const deadline = start + (compactCutoff(result.cycle) - result.serverNow);
            if (result.cycle <= lastCycle || deadline <= Date.now()) return retry();
            clearTimeout(timer);
            pending = undefined;
            backoff = 2_000;
            lastCycle = result.cycle;
            nextAt = deadline;
            displayed = true;
            show(result);
            timer = setTimeout(wake, nextAt - Date.now());
        }, error => {
            if (!request.signal.aborted) {
                if (error instanceof SyntaxError) retire();
                else retry();
            }
        });
    }
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', resume);
    window.addEventListener(SESSION_EXPIRED_EVENT, retire);
    wake();
    return stop;
}
