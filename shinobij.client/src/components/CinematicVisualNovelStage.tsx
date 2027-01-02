import "../styles/cinematic-vn.css";
import {
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { isLowEndMobile, prefersReducedMotion } from "../lib/device-tier";
import { useBodyScrollLock } from "../lib/useBodyScrollLock";
import { startVnAmbience, stopVnAmbience } from "../lib/vn-cinematic-sfx";
import {
    resolveVnScoreKey,
    startVnScore,
    stopVnScore,
} from "../lib/vn-cinematic-score";
import type { ResolvedVnPresentation } from "../lib/vn-presentation";
import { vnPlayerFigure, vnPortraitFrame } from "../lib/vn-portrait-framing";
import { advanceVnTypewriter, type VnTypedState } from "../lib/vn-typewriter";

type Actor = {
    name: string;
    image: string;
    initials: string;
    hidden?: boolean;
    speaking?: boolean;
    player?: boolean;
};

type TextSpeed = "normal" | "fast" | "instant";
type TextSize = "default" | "large" | "xlarge";
type Contrast = "standard" | "high";

function initialAutoRead(): boolean {
    if (typeof window === "undefined") return false;
    try {
        return window.localStorage.getItem("vnAutoRead.v1") === "1";
    } catch {
        return false;
    }
}

function initialTextSpeed(): TextSpeed {
    if (typeof window === "undefined") return "normal";
    try {
        const saved = window.localStorage.getItem("vnTextSpeed.v1");
        if (saved === "fast" || saved === "instant") return saved;
    } catch { /* private mode */ }
    return "normal";
}

function nextTextSpeed(speed: TextSpeed): TextSpeed {
    if (speed === "normal") return "fast";
    if (speed === "fast") return "instant";
    return "normal";
}

function titleForSpeed(speed: TextSpeed): string {
    if (speed === "normal") return "Text: Normal";
    if (speed === "fast") return "Text: Fast";
    return "Text: Instant";
}

function initialTextSize(): TextSize {
    if (typeof window === "undefined") return "default";
    try {
        const saved = window.localStorage.getItem("vnTextSize.v1");
        if (saved === "large" || saved === "xlarge") return saved;
    } catch { /* private mode */ }
    return "default";
}

function nextTextSize(size: TextSize): TextSize {
    if (size === "default") return "large";
    if (size === "large") return "xlarge";
    return "default";
}

function titleForTextSize(size: TextSize): string {
    if (size === "large") return "Text size: Large";
    if (size === "xlarge") return "Text size: Extra large";
    return "Text size: Default";
}

function initialContrast(): Contrast {
    if (typeof window === "undefined") return "standard";
    try {
        return window.localStorage.getItem("vnContrast.v1") === "high" ? "high" : "standard";
    } catch {
        return "standard";
    }
}

const FOCUSABLE_SELECTOR = [
    "button:not([disabled])",
    "a[href]",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    "[tabindex]:not([tabindex='-1'])",
].join(",");

function focusableElements(root: HTMLElement): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter((element) => element.getClientRects().length > 0 && element.getAttribute("aria-hidden") !== "true");
}

// A tap advances, so a line too long for the fixed box would lose its end. Move
// to the unread part instead and report that the tap was spent.
function revealUnreadLine(dialogue: HTMLElement | null): boolean {
    if (!dialogue) return false;
    for (const scroller of [dialogue.querySelector(".cvn-dialogue-text"), dialogue]) {
        if (!scroller || scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 1) continue;
        const from = scroller.scrollTop;
        // Keep some overlap and never skip a viewport of a large-text line.
        scroller.scrollTop = from + Math.max(1, scroller.clientHeight * 0.8);
        if (scroller.scrollTop !== from) return true;
    }
    return false;
}

function ActorPortrait({ actor, side }: { actor: Actor; side: "left" | "right" }) {
    const [failed, setFailed] = useState<readonly string[]>([]);
    const [dimensions, setDimensions] = useState<{ source: string; aspect: "tall" | "square" | "wide" }>({ source: "", aspect: "tall" });
    // A starter's square portrait stands in the scene as its full-body figure;
    // the portrait comes back only if that figure fails to load.
    const figure = actor.player ? vnPlayerFigure(actor.image) : "";
    const source = figure && !failed.includes(figure) ? figure : actor.image;
    const loaded = dimensions.source === source;
    const aspect = loaded ? dimensions.aspect : "tall";
    const showImage = Boolean(source) && !failed.includes(source);
    const frame = vnPortraitFrame(source, actor.player);
    // The standees are painted turned to the viewer's left; on the left of the
    // stage that faces away from the other speaker, so mirror them there.
    const mirrored = Boolean(figure) && source === figure && side === "left";

    if (!showImage) return <span aria-hidden="true">{actor.initials}</span>;
    const portrait = (
            <img
                src={source}
                alt=""
                className={`cvn-avatar-${aspect}${mirrored ? " cvn-avatar-mirrored" : ""}`}
                style={actor.player && !loaded ? { visibility: "hidden" } : undefined}
                onLoad={(event) => {
                    const { naturalWidth, naturalHeight } = event.currentTarget;
                    const ratio = naturalHeight > 0 ? naturalWidth / naturalHeight : 0;
                    setDimensions({ source, aspect: ratio >= 1.18 ? "wide" : ratio >= .78 ? "square" : "tall" });
                }}
                onError={() => setFailed((previous) => [...previous, source])}
            />
    );
    if (!frame) return portrait;
    return <div className="cvn-portrait-frame" style={{
        "--cvn-portrait-aspect": frame.aspect,
        "--cvn-portrait-width": `${100 / frame.width}%`,
        "--cvn-portrait-left": `${-100 * frame.x / frame.width}%`,
        "--cvn-portrait-top": `${-100 * frame.y / frame.height}%`,
        "--cvn-portrait-fade-start": `${frame.height * 86}%`,
        "--cvn-portrait-fade-end": `${frame.height * 100}%`,
    } as CSSProperties}>{portrait}</div>;
}

function SettingsIcon() {
    return (
        <svg className="cvn-settings-icon" aria-hidden="true" viewBox="0 0 24 24" focusable="false">
            <path d="M12 8.1a3.9 3.9 0 1 0 0 7.8 3.9 3.9 0 0 0 0-7.8Z" />
            <path d="m19.4 13.5 1.4 1.1-1.9 3.3-1.7-.7a8 8 0 0 1-1.7 1l-.2 1.8h-3.8l-.2-1.8a8 8 0 0 1-1.7-1l-1.7.7L6 14.6l1.4-1.1a8.6 8.6 0 0 1 0-2L6 10.4l1.9-3.3 1.7.7a8 8 0 0 1 1.7-1l.2-1.8h3.8l.2 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.9 3.3-1.4 1.1a8.6 8.6 0 0 1 0 2Z" />
        </svg>
    );
}

export function CinematicVisualNovelStage({
    eventId,
    eventLabel,
    pageTitle,
    speaker,
    spoken,
    pageIndex,
    pageCount,
    lineIndex,
    lineCount,
    left,
    right,
    presentation,
    surface = "immersive",
    allowStageAdvance,
    advanceOnClick = false,
    onAdvance,
    onCancel,
    cancelLabel = "Skip",
    progressLabel = "Page",
    renderFooter,
}: {
    eventId: string;
    eventLabel: string;
    pageTitle: string;
    /** The authored setting line. No longer drawn on the stage (owner 2026-12-17);
     * still passed so the scene data keeps it for other readers. */
    scene: string;
    speaker: string;
    spoken: string;
    pageIndex: number;
    pageCount: number;
    lineIndex: number;
    lineCount: number;
    left: Actor;
    right: Actor;
    presentation: ResolvedVnPresentation;
    surface?: "immersive" | "preview";
    allowStageAdvance: boolean;
    advanceOnClick?: boolean;
    onAdvance: () => void;
    onCancel: () => void;
    cancelLabel?: string;
    progressLabel?: string;
    renderFooter: (typingDone: boolean) => ReactNode;
}) {
    const reduced = prefersReducedMotion();
    const liteFx = isLowEndMobile();
    const [speed, setSpeed] = useState<TextSpeed>(initialTextSpeed);
    const [textSize, setTextSize] = useState<TextSize>(initialTextSize);
    const [contrast, setContrast] = useState<Contrast>(initialContrast);
    const [autoRead, setAutoRead] = useState(initialAutoRead);
    const textKey = `${eventId}:${pageIndex}:${lineIndex}:${spoken}`;
    const [typed, setTyped] = useState<VnTypedState>({ key: "", count: 0 });
    const [settingsOpenKey, setSettingsOpenKey] = useState("");
    const lastCompleteRef = useRef(0);
    const rootRef = useRef<HTMLDivElement>(null);
    const dialogueRef = useRef<HTMLElement>(null);
    const settingsToggleRef = useRef<HTMLButtonElement>(null);
    const settingsMenuId = useId();
    const immersive = surface === "immersive";
    const settingsKey = `${eventId}:${pageIndex}`;
    const settingsOpen = settingsOpenKey === settingsKey;
    const scoreKey = useMemo(() => resolveVnScoreKey(eventId, eventLabel), [eventId, eventLabel]);

    useBodyScrollLock(immersive);

    useEffect(() => {
        if (!immersive) return;
        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const animationFrame = window.requestAnimationFrame(() => {
            const stage = rootRef.current;
            if (stage && !stage.contains(document.activeElement)) stage.focus({ preventScroll: true });
        });
        return () => {
            window.cancelAnimationFrame(animationFrame);
            previousFocus?.focus();
        };
    }, [immersive]);

    // The box is a fixed size, so a line that scrolled would otherwise leave the
    // next one starting partway down.
    useLayoutEffect(() => {
        if (dialogueRef.current) dialogueRef.current.scrollTop = 0;
    }, [textKey]);

    const instant = reduced || speed === "instant";
    const typedCount = instant
        ? spoken.length
        : typed.key === textKey
            ? typed.count
            : 0;
    const typingDone = typedCount >= spoken.length;
    const displayed = instant ? spoken : spoken.slice(0, typedCount);

    useEffect(() => {
        if (!spoken || instant) return;
        const increment = speed === "fast" ? 3 : 2;
        const interval = speed === "fast" ? 14 : 23;
        let count = 0;
        const id = window.setInterval(() => {
            count = Math.min(spoken.length, count + increment);
            setTyped((current) => {
                const next = advanceVnTypewriter(current, textKey, count, spoken.length);
                if (next === current) window.clearInterval(id);
                return next;
            });
            if (count >= spoken.length) window.clearInterval(id);
        }, interval);
        return () => window.clearInterval(id);
    }, [instant, speed, spoken, textKey]);

    useEffect(() => {
        startVnAmbience(presentation.ambience);
        startVnScore(scoreKey);
    }, [presentation.ambience, scoreKey]);

    useEffect(() => () => {
        stopVnAmbience(700);
        stopVnScore(900);
    }, []);

    const completeTyping = useCallback(() => {
        lastCompleteRef.current = Date.now();
        setTyped({ key: textKey, count: spoken.length });
    }, [spoken.length, textKey]);

    const cycleTextSpeed = useCallback(() => {
        setSpeed((current) => {
            const next = nextTextSpeed(current);
            try { window.localStorage.setItem("vnTextSpeed.v1", next); } catch { /* private mode */ }
            return next;
        });
    }, []);

    const cycleTextSize = useCallback(() => {
        setTextSize((current) => {
            const next = nextTextSize(current);
            try { window.localStorage.setItem("vnTextSize.v1", next); } catch { /* private mode */ }
            return next;
        });
    }, []);

    const toggleContrast = useCallback(() => {
        setContrast((current) => {
            const next = current === "standard" ? "high" : "standard";
            try { window.localStorage.setItem("vnContrast.v1", next); } catch { /* private mode */ }
            return next;
        });
    }, []);

    const toggleAutoRead = useCallback(() => {
        setAutoRead((current) => {
            const next = !current;
            try { window.localStorage.setItem("vnAutoRead.v1", next ? "1" : "0"); } catch { /* private mode */ }
            return next;
        });
    }, []);

    // Latest-ref: parents pass a fresh `onAdvance` on every render (idle regen
    // re-renders them each second). Depending on it directly re-created
    // `advance`, which restarted the auto-read timer below before it could fire.
    const onAdvanceRef = useRef(onAdvance);
    useLayoutEffect(() => { onAdvanceRef.current = onAdvance; });

    const advance = useCallback(() => {
        startVnAmbience(presentation.ambience);
        startVnScore(scoreKey);
        if (!typingDone) {
            completeTyping();
            return;
        }
        if (!allowStageAdvance || Date.now() - lastCompleteRef.current < 240) return;
        onAdvanceRef.current();
    }, [allowStageAdvance, completeTyping, presentation.ambience, scoreKey, typingDone]);

    const advanceByPlayer = useCallback(() => {
        if (typingDone && allowStageAdvance && revealUnreadLine(dialogueRef.current)) return;
        advance();
    }, [advance, allowStageAdvance, typingDone]);

    useEffect(() => {
        if (!autoRead || !typingDone || !allowStageAdvance || settingsOpen) return;
        const readingDelay = Math.min(6_800, Math.max(2_600, 1_400 + spoken.length * 32));
        let timer: ReturnType<typeof window.setTimeout>;
        const readNextPart = () => {
            if (document.hidden) return;
            if (revealUnreadLine(dialogueRef.current)) {
                // Newly exposed text gets its own reading interval. Advancing
                // directly would hide the end of a fixed-height long line.
                timer = window.setTimeout(readNextPart, readingDelay);
            } else advance();
        };
        timer = window.setTimeout(readNextPart, readingDelay);
        return () => window.clearTimeout(timer);
    }, [advance, allowStageAdvance, autoRead, settingsOpen, spoken.length, textKey, typingDone]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
            const root = rootRef.current;
            if (!root || (!immersive && !root.contains(document.activeElement))) return;
            const target = event.target instanceof Element ? event.target : null;
            const dialog = target?.closest('[role="dialog"], [role="alertdialog"]');
            if (dialog && dialog !== root) return;
            if (event.key === "Tab" && immersive) {
                const focusable = focusableElements(root);
                if (!focusable.length) {
                    event.preventDefault();
                    root.focus();
                    return;
                }
                const active = document.activeElement;
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (active === root || !(active instanceof Node) || !root.contains(active)) {
                    event.preventDefault();
                    (event.shiftKey ? last : first).focus();
                    return;
                }
                if (event.shiftKey && active === first) {
                    event.preventDefault();
                    last.focus();
                    return;
                }
                if (!event.shiftKey && active === last) {
                    event.preventDefault();
                    first.focus();
                }
                return;
            }
            if (event.key === "Escape") {
                event.preventDefault();
                if (event.repeat) return;
                if (settingsOpen) {
                    setSettingsOpenKey("");
                    settingsToggleRef.current?.focus({ preventScroll: true });
                    return;
                }
                onCancel();
                return;
            }
            // Keep the line still while changing reading preferences. Let native
            // controls handle Enter and Space without also advancing the scene.
            if (settingsOpen || target?.closest("button, input, textarea, select, a, [contenteditable]")) return;
            if (event.key === "Enter" || event.key === " " || event.key === "ArrowRight") {
                event.preventDefault();
                advanceByPlayer();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [advanceByPlayer, immersive, onCancel, settingsOpen]);

    const actorClass = (side: "left" | "right", actor: Actor) => [
        "cvn-actor",
        `is-${side}`,
        actor.speaking ? "is-speaking" : "is-listening",
        actor.player ? "is-player" : "",
        `enters-${presentation.actorEntrance}`,
    ].filter(Boolean).join(" ");

    const rootClass = [
        "cvn-root",
        immersive ? "is-immersive" : "is-preview",
        presentation.premium ? "is-premium" : "is-automatic",
        `tone-${presentation.tone}`,
        `shot-${presentation.shot}`,
        `focus-${presentation.focus}`,
        `transition-${presentation.transition}`,
        `impact-${presentation.impact}`,
        `text-${textSize}`,
        `contrast-${contrast}`,
        !left.hidden ? "has-left-actor" : "",
        !right.hidden ? "has-right-actor" : "",
        presentation.titleCard && pageIndex === 0 ? "has-title-card" : "",
        eventId.toLowerCase().includes("moonshadow") ? "is-moonshadow" : "",
        reduced ? "is-reduced" : "",
        liteFx ? "is-lite" : "",
    ].filter(Boolean).join(" ");

    const rootStyle = useMemo(() => ({
        "--cvn-background": presentation.backgroundImage ? `url("${presentation.backgroundImage}")` : "none",
        "--cvn-background-position": presentation.backgroundPosition,
    } as CSSProperties), [presentation.backgroundImage, presentation.backgroundPosition]);

    const atmosphere = !reduced && !liteFx && presentation.atmosphere !== "none";
    // If a scene sits over live choices, dismissing it on touch-down can
    // send the same gesture's later click to the newly exposed button.
    const onStagePress = (event: { target: EventTarget }) => {
        rootRef.current?.focus({ preventScroll: true });
        const target = event.target as HTMLElement;
        if (settingsOpen && !target.closest(".cvn-settings-wrap")) {
            setSettingsOpenKey("");
            return;
        }
        if (target.closest("button, input, textarea, select, a")) return;
        advanceByPlayer();
    };
    const content = (
        <div
            ref={rootRef}
            className={rootClass}
            style={rootStyle}
            role="dialog"
            tabIndex={-1}
            aria-modal={immersive ? "true" : undefined}
            aria-label={`${pageTitle} visual novel scene`}
            data-gamepad-mode={immersive ? "visual-novel" : undefined}
            {...(advanceOnClick ? { onClick: onStagePress } : { onPointerDown: onStagePress })}
        >
            <div className={`cvn-backdrop motion-${presentation.backgroundMotion}`} aria-hidden="true" />
            <div className="cvn-depth-haze" aria-hidden="true" />
            {atmosphere && (
                <div className={`cvn-atmosphere atmosphere-${presentation.atmosphere}`} aria-hidden="true">
                    {Array.from({ length: 14 }, (_, index) => (
                        <i key={index} />
                    ))}
                </div>
            )}
            <div className="cvn-color-grade" aria-hidden="true" />
            <div className="cvn-vignette" aria-hidden="true" />
            <div className="cvn-letterbox is-top" aria-hidden="true" />
            <div className="cvn-letterbox is-bottom" aria-hidden="true" />

            <header className="cvn-topbar">
                <div className="cvn-chapter-mark">
                    <span>{eventLabel}</span>
                    <strong>{pageTitle}</strong>
                </div>
                <div className="cvn-top-actions">
                    <span className="cvn-progress" aria-label={`${progressLabel} ${pageIndex + 1} of ${pageCount}, line ${lineIndex + 1} of ${lineCount}`}>
                        {String(pageIndex + 1).padStart(2, "0")} / {String(pageCount).padStart(2, "0")}
                    </span>
                    <button
                        type="button"
                        className="cvn-quiet-control cvn-desktop-setting"
                        onClick={cycleTextSpeed}
                    >
                        {titleForSpeed(speed)}
                    </button>
                    <div className="cvn-settings-wrap">
                        <button
                            type="button"
                            ref={settingsToggleRef}
                            className="cvn-icon-control cvn-settings-toggle"
                            aria-label="Visual novel settings"
                            aria-expanded={settingsOpen}
                            aria-controls={settingsMenuId}
                            onClick={() => {
                                setSettingsOpenKey((openKey) => openKey === settingsKey ? "" : settingsKey);
                            }}
                        >
                            <SettingsIcon />
                        </button>
                        {settingsOpen && (
                            <div id={settingsMenuId} className="cvn-settings-menu" role="group" aria-label="Reading settings">
                                <span className="cvn-settings-progress">
                                    {progressLabel} {pageIndex + 1}/{pageCount} · Line {lineIndex + 1}/{lineCount}
                                </span>
                                <button type="button" onClick={cycleTextSpeed}>
                                    {titleForSpeed(speed)}
                                </button>
                                <button type="button" onClick={cycleTextSize}>
                                    {titleForTextSize(textSize)}
                                </button>
                                <button
                                    type="button"
                                    aria-pressed={contrast === "high"}
                                    onClick={toggleContrast}
                                >
                                    Contrast: {contrast === "high" ? "High" : "Standard"}
                                </button>
                                <button
                                    type="button"
                                    aria-pressed={autoRead}
                                    onClick={toggleAutoRead}
                                >
                                    Auto-read: {autoRead ? "On" : "Off"}
                                </button>
                            </div>
                        )}
                    </div>
                    <button type="button" className="cvn-skip" onClick={onCancel}>{cancelLabel}</button>
                </div>
            </header>

            {presentation.titleCard && pageIndex === 0 && (
                <div className="cvn-title-card" aria-hidden="true">
                    <span>{eventLabel}</span>
                    <strong>{pageTitle}</strong>
                </div>
            )}

            <main className="cvn-stage">
                {!left.hidden && (
                    <figure className={actorClass("left", left)}>
                        <ActorPortrait actor={left} side="left" />
                        <figcaption>{left.name.toLowerCase() === "player" ? "You" : left.name}</figcaption>
                    </figure>
                )}
                {!right.hidden && (
                    <figure className={actorClass("right", right)}>
                        <ActorPortrait actor={right} side="right" />
                        <figcaption>{right.name.toLowerCase() === "player" ? "You" : right.name}</figcaption>
                    </figure>
                )}
            </main>

            <section ref={dialogueRef} className="cvn-dialogue-shell">
                <span className="ui-sr-only" aria-live="polite" aria-atomic="true">
                    {speaker}: {spoken}
                </span>
                <div className="cvn-speaker">{speaker}</div>
                <p key={textKey} className="cvn-dialogue-text">
                    {displayed}
                    {!typingDone && <span className="cvn-caret" aria-hidden="true" />}
                </p>
                <div className="cvn-dialogue-footer">
                    {renderFooter(typingDone)}
                    {autoRead && typingDone && allowStageAdvance && (
                        <button
                            type="button"
                            className="cvn-auto-status"
                            title="Turn auto-read off"
                            onClick={toggleAutoRead}
                        >
                            Auto
                        </button>
                    )}
                    {!typingDone && <span className="cvn-tap-hint">Tap to reveal the line</span>}
                </div>
            </section>
        </div>
    );

    if (immersive && typeof document !== "undefined") return createPortal(content, document.body);
    return content;
}
