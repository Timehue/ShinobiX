import { useLayoutEffect, useMemo, useRef, useState } from "react";

type Progress = { current: number; total: number; label: string };

export type RelicImageTask = {
    signal: AbortSignal;
    progress: (value: Progress) => void;
    imageAt: (key: string) => string | undefined;
};

type State = { session: object; busy: boolean; message?: string; progress?: Progress };

// Own the queue in AdminPanel so an accepted batch survives changing tabs.
// A sign-out or a different staff session always cancels the remaining work.
export function useRelicImageJob(adminPw: string, images: Record<string, string>) {
    const session = useMemo(() => ({ enabled: !!adminPw }), [adminPw]);
    const controller = useRef<AbortController | null>(null);
    const latest = useRef(images);
    const [state, setState] = useState<State>({ session, busy: false });
    useLayoutEffect(() => { latest.current = images; }, [images]);
    useLayoutEffect(() => () => {
        controller.current?.abort();
        controller.current = null;
    }, [session]);

    async function run(task: (context: RelicImageTask) => Promise<string | undefined>) {
        if (controller.current || !session.enabled) return;
        const current = new AbortController();
        controller.current = current;
        const { signal } = current;
        setState({ session, busy: true });
        const progress = (value: Progress) => {
            if (!signal.aborted) setState({ session, busy: true, progress: value });
        };
        try {
            const message = await task({ signal, progress, imageAt: key => latest.current[key] });
            if (!signal.aborted) setState({ session, busy: false, message });
        } catch (error) {
            if (!signal.aborted) setState({
                session, busy: false,
                message: error instanceof Error ? error.message : "Image update interrupted. Check the saved slot before retrying.",
            });
        } finally {
            if (controller.current === current) controller.current = null;
        }
    }

    const active = state.session === session ? state : null;
    return { run, disabled: !session.enabled || !!active?.busy, progress: active?.progress, message: active?.message };
}

export type RelicImageJob = ReturnType<typeof useRelicImageJob>;
