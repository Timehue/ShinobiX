/**
 * Per-screen error boundary.
 *
 * The top-level ErrorBoundary (main.tsx) catches everything but, on a render
 * crash, replaces the WHOLE app with a reload card — so a bug in one screen
 * takes down the nav too. This boundary wraps just the active-screen region
 * (keyed by `screen` in App.tsx), so a crash degrades that ONE view to an inline
 * card while the side menu / mobile nav keep working — and because it's keyed by
 * screen, navigating away remounts it and clears the error automatically.
 *
 * Inline (not full-screen) fallback. A lazy-chunk error (stale deploy) takes the
 * same single automatic reload as the top-level boundary (lib/chunk-load-recovery);
 * when that reload has already been spent, this shows the card instead.
 */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { RecoveryActions } from "./RecoveryActions";
import { JourneySeal } from "./JourneySeal";
import { reportError } from "../lib/sentry";
import { isChunkLoadError, reloadOnceForChunkLoadError } from "../lib/chunk-load-recovery";
import { captureProductEvent } from "../lib/analytics";

const PRODUCT_ANALYTICS_ENABLED = import.meta.env.VITE_PRODUCT_ANALYTICS_ENABLED === "1";

type Props = { children: ReactNode };
type State = { error: Error | null };

export class ScreenErrorBoundary extends Component<Props, State> {
    state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    componentDidCatch(error: Error, info: ErrorInfo): void {
        console.error("[ScreenErrorBoundary]", error, info?.componentStack);
        if (isChunkLoadError(error)) {
            reloadOnceForChunkLoadError(error);
            return;
        }
        reportError(error, { componentStack: info?.componentStack, source: "screen" });
        if (PRODUCT_ANALYTICS_ENABLED) {
            captureProductEvent("recoverable_ui_error_shown", {
                source: "screen_boundary",
                errorCategory: "render_error",
            });
        }
    }

    render(): ReactNode {
        if (!this.state.error) return this.props.children;
        const chunk = isChunkLoadError(this.state.error);
        return (
            <div role="alert" className="screen-status screen-recovery">
                <JourneySeal />
                <h2>{chunk ? "A new version is available" : "This screen hit a snag"}</h2>
                <p>
                    {/* Never claim progress is saved — this boundary has no idea
                        whether the last autosave landed, and saying so has talked
                        players into reloading away unsaved state. */}
                    {chunk
                        ? "The game was updated while you were playing. Reload to get the latest version. Anything since your last autosave may not have been stored."
                        : "Something went wrong drawing this view. Going to another screen keeps this session (and any unsaved progress) alive. Reloading may lose changes since the last autosave."}
                </p>
                <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className={chunk ? "screen-reload update" : "screen-reload"}
                >
                    {chunk ? "Reload to continue" : "Reload the game"}
                </button>
                <div style={{ marginTop: 12 }}><RecoveryActions /></div>
            </div>
        );
    }
}
