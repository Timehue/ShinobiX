/**
 * Top-level React error boundary.
 *
 * Without one, ANY render-time exception or a failed lazy-chunk import unmounts
 * the entire React tree to a blank white screen with no message — the most
 * likely "the game is broken" report at launch, since a stale index.html after
 * a deploy points at hashed chunk URLs that 404 until the page is reloaded.
 *
 * Behaviour:
 *   • Render error  → themed "Something went wrong" card with a Reload button.
 *   • Chunk-load error (missing or interrupted download) → ONE automatic reload to pull the fresh
 *     index.html + hashed chunks, at most once per tab per few minutes (see
 *     lib/chunk-load-recovery) so it can never loop. If the reload doesn't
 *     help, the card is shown.
 *
 * Styles are inline so the boundary still renders even if the CSS bundle itself
 * is the thing that failed to load.
 */
import { Component, type ErrorInfo, type ReactNode } from "react";
import { JourneySeal } from "./JourneySeal";
import { RecoveryActions, RecoveryMessage } from "./RecoveryActions";
import { reportError } from "../lib/sentry";
import {
    isChunkLoadError,
    reloadClearingChunkFlag,
    reloadOnceForChunkLoadError,
} from "../lib/chunk-load-recovery";
import { captureProductEvent } from "../lib/analytics";

const PRODUCT_ANALYTICS_ENABLED = import.meta.env.VITE_PRODUCT_ANALYTICS_ENABLED === "1";

type Props = { children: ReactNode };
type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
    state: State = { error: null };

    static getDerivedStateFromError(error: Error): State {
        return { error };
    }

    // No componentDidMount clearing the reload guard: this boundary mounts
    // before any lazy chunk loads, so a clean mount proves nothing, and clearing
    // there let a chunk that always fails reload the page forever. The guard
    // expires on its own (lib/chunk-load-recovery).

    componentDidCatch(error: Error, info: ErrorInfo): void {
        console.error("[ErrorBoundary]", error, info?.componentStack);
        if (isChunkLoadError(error)) {
            // A fresh document can resolve an old asset URL. A failed request
            // alone cannot tell us whether the game was updated.
            reloadOnceForChunkLoadError(error);
            return;
        }
        // Genuine render crash — report it so we hear about it from tooling, not
        // from players. No-op when Sentry is disabled (DSN unset).
        reportError(error, { componentStack: info?.componentStack });
        if (PRODUCT_ANALYTICS_ENABLED) {
            captureProductEvent("recoverable_ui_error_shown", {
                source: "root_boundary",
                errorCategory: "render_error",
            });
        }
    }

    private reload = (): void => {
        reloadClearingChunkFlag();
    };

    render(): ReactNode {
        if (!this.state.error) return this.props.children;
        const chunk = isChunkLoadError(this.state.error);
        return (
            <div
                role="alert"
                style={{
                    position: "fixed",
                    inset: 0,
                    zIndex: 2147483647,
                    display: "flex",
                    alignItems: "safe center",
                    justifyContent: "center",
                    overflowY: "auto",
                    scrollPaddingBlock: 14,
                    padding: "max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left))",
                    background: "radial-gradient(ellipse at center, #2c2117, #100e0c)",
                    color: "var(--paper, #f8ead2)",
                    fontFamily: "var(--font-body, system-ui, sans-serif)",
                }}
            >
                <div
                    className="recovery-shell"
                    onFocus={event => event.target.scrollIntoView({ block: "nearest", behavior: "instant" })}
                    style={{
                        maxWidth: 440,
                        width: "100%",
                        textAlign: "center",
                        boxSizing: "border-box",
                        overflowWrap: "anywhere",
                        background: "#1c1713",
                        border: "1px solid rgba(230, 196, 119, 0.35)",
                        padding: "clamp(16px, 4vw, 28px)",
                        boxShadow: "0 18px 60px rgba(0,0,0,0.6)",
                    }}
                >
                    <JourneySeal />
                    <h1 style={{ font: "600 22px/1.25 var(--font-display, Georgia, serif)", color: "#f2d498", margin: "10px 0 8px" }}>
                        {chunk ? "Loading interrupted" : "Something went wrong"}
                    </h1>
                    <p style={{ fontSize: 15, lineHeight: 1.5, color: "var(--text-dim, #d8cdb9)", margin: "0 0 20px" }}>
                        <RecoveryMessage loadFailed={chunk} />
                    </p>
                    <RecoveryActions compact onReload={this.reload} />
                </div>
            </div>
        );
    }
}
