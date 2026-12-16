import { useState, type CSSProperties, type ReactNode } from "react";
import { FlowingMist } from "../../components/FlowingMist";
import { isDesktopSafari } from "../../lib/desktop-safari";

/**
 * Leaves on the wind, each its own sprite so it can tumble. They come in three
 * gusts: every leaf takes the same time to cross, so a gust stays together,
 * and within a gust the leaves start a moment apart at different heights.
 * Most are small and far; a few are large and near. Each entry is sprite
 * index, start height (% of the panel), size (% of panel height), seconds for
 * one turn-over, and a negative delay so the air is already full on opening.
 */
const WIND_CROSSING_SECONDS = 7.5;
const WIND_LEAVES: ReadonlyArray<readonly [number, number, number, number, number]> = Array.from({ length: 30 }, (_, index) => {
    const noise = (salt: number) => { const value = Math.sin((index + 1) * salt) * 43758.5453; return value - Math.floor(value); };
    const gust = index % 3;
    const near = noise(7.13);
    const size = near > 0.9 ? 11 + noise(3.7) * 3 : near > 0.6 ? 7 + noise(3.7) * 2.5 : 3.6 + noise(3.7) * 2.4;
    return [index % 6, noise(12.9898) * 74, size, 1.6 + noise(5.31) * 1.8, -(gust * 2.5 + noise(9.77) * 2.2)] as const;
});
/** How the weather layer moves across an open panel. */
export type CreatorPanelWeather = "rain" | "snow" | "leaves" | "smoke" | "plume" | "mist" | "dust";

/**
 * Separate painted layers that move when the panel opens. With these, the
 * option's `art` is the empty scene behind them.
 */
export type CreatorPanelLayers = {
    figure?: string;
    banner?: { pole: string; cloth: string };
    weather?: { art: string; motion: CreatorPanelWeather };
    /**
     * Motion in the painting itself, for a panel whose subject is an element:
     * blood that writhes, lava that runs, shadow that pours out, a fist that
     * lands. `art` is the mask or the plate that kind needs.
     */
    effect?: { kind: "blood" | "lava" | "shadow" | "slam"; art: string; subject?: string };
};

export type CreatorPanelOption = {
    id: string;
    /** Large name on the panel. */
    name: string;
    /** Small line above the name, shown only on the open panel. */
    kicker?: string;
    /** Painted backdrop, a public URL. The subject sits in the middle third. */
    art: string;
    layers?: CreatorPanelLayers;
    /** One accent colour for the underline and the chosen mark. */
    accent: string;
    /** Body shown on the open panel. */
    children: ReactNode;
};

/** Only the open Moonshadow panel and its character preview need a running canvas. */
export function CreatorWeatherLayer({ weather, open = true }: { weather?: { art: string; motion: CreatorPanelWeather }; open?: boolean }) {
    if (!weather) return null;
    // Desktop Safari stops drawing frames under this canvas, so it goes without the mist.
    if (weather.motion === "smoke") return open && !isDesktopSafari() ? <FlowingMist moonshadow /> : null;
    if (weather.motion !== "leaves") {
        return <span className={`cc-panel-weather is-${weather.motion}`} style={{ backgroundImage: `url("${weather.art}")` }} />;
    }
    return (
        <span className="cc-panel-leaves" style={{ "--cc-leaf-art": `url("${weather.art}")` } as CSSProperties}>
            {WIND_LEAVES.map(([sprite, top, size, turn, delay], index) => (
                <i
                    key={index}
                    style={{ "--cc-leaf-x": `${sprite * 20}%`, top: `${top}%`, width: `${size}cqh`, animationDuration: `${WIND_CROSSING_SECONDS}s, ${turn}s, ${turn * 1.9}s`, animationDelay: `${delay}s, ${delay}s, ${delay * 1.3}s` } as CSSProperties}
                />
            ))}
        </span>
    );
}

/**
 * A row of painted panels. The one under the pointer (or holding focus) opens
 * wide and the rest narrow and dim; with no pointer on the row the chosen one
 * stays open. On a phone the row becomes a stack and a tap both opens and
 * chooses. `optionClassName` keeps the class the old cards had, which the e2e
 * suites click by.
 */
export function CreatorPanelSelect({ label, options, selectedId, onSelect, optionClassName, chosenLabel, tall }: {
    label: string;
    options: CreatorPanelOption[];
    selectedId: string;
    onSelect: (id: string) => void;
    optionClassName: string;
    chosenLabel: string;
    /** For a long body: the open panel is wider and its text flows up from the bottom. */
    tall?: boolean;
}) {
    const [previewId, setPreviewId] = useState<string | null>(null);
    const openId = previewId ?? selectedId;
    return (
        <div className={`cc-panels${tall ? " is-tall" : ""}`} aria-label={label} onMouseLeave={() => setPreviewId(null)}>
            {/* Warps the blood in a painting so its tendrils writhe. */}
            <svg className="cc-panel-defs" width="0" height="0" aria-hidden="true" focusable="false">
                <filter id="cc-panel-warp" x="-5%" y="-5%" width="110%" height="110%">
                    <feTurbulence type="fractalNoise" baseFrequency="0.011 0.024" numOctaves="2" seed="4" result="noise">
                        <animate attributeName="baseFrequency" dur="11s" values="0.011 0.024;0.017 0.016;0.011 0.024" repeatCount="indefinite" />
                    </feTurbulence>
                    <feDisplacementMap in="SourceGraphic" in2="noise" scale="16" xChannelSelector="R" yChannelSelector="G" />
                </filter>
                {/* Faster and finer, for molten rock that boils. */}
                <filter id="cc-panel-boil" x="-5%" y="-5%" width="110%" height="110%">
                    <feTurbulence type="turbulence" baseFrequency="0.035 0.05" numOctaves="2" seed="9" result="noise">
                        <animate attributeName="baseFrequency" dur="3.2s" values="0.035 0.05;0.05 0.036;0.035 0.05" repeatCount="indefinite" />
                    </feTurbulence>
                    <feDisplacementMap in="SourceGraphic" in2="noise" scale="13" xChannelSelector="R" yChannelSelector="G" />
                </filter>
            </svg>            {options.map((option) => {
                const selected = option.id === selectedId;
                const open = option.id === openId;
                const layers = option.layers;
                return (
                    <button
                        key={option.id}
                        type="button"
                        className={`${optionClassName} cc-panel${open ? " is-open" : ""}${selected ? " is-selected" : ""}`}
                        aria-pressed={selected}
                        style={{ "--cc-panel-art": `url("${option.art}")`, "--cc-panel-accent": option.accent } as CSSProperties}
                        onMouseEnter={() => setPreviewId(option.id)}
                        onFocus={() => setPreviewId(option.id)}
                        onBlur={() => setPreviewId(null)}
                        onClick={() => { onSelect(option.id); setPreviewId(option.id); }}
                    >
                        <span className={`cc-panel-art${layers ? " has-layers" : ""}${layers?.effect ? ` fx-${layers.effect.kind}` : ""}`} aria-hidden="true">
                            {layers?.effect && (
                                <span
                                    className={`cc-panel-fx is-${layers.effect.kind}`}
                                    style={{ "--cc-fx-art": `url("${layers.effect.art}")`, "--cc-fx-subject": layers.effect.subject ? `url("${layers.effect.subject}")` : "none" } as CSSProperties}
                                ><i /><i /></span>
                            )}
                            {layers?.banner && (
                                <span className="cc-panel-banner">
                                    <img className="cc-panel-pole" src={layers.banner.pole} alt="" />
                                    <img className="cc-panel-cloth" src={layers.banner.cloth} alt="" />
                                </span>
                            )}
                            {layers?.figure && <img className="cc-panel-figure" src={layers.figure} alt="" />}
                            <CreatorWeatherLayer weather={layers?.weather} open={open} />
                        </span>
                        <span className="cc-panel-head">
                            {option.kicker && <span className="cc-panel-kicker">{option.kicker}</span>}
                            <span className="cc-panel-name">{option.name}</span>
                        </span>
                        {selected && <span className="cc-panel-chosen">{chosenLabel}</span>}
                        <span className="cc-panel-body">{option.children}</span>
                    </button>
                );
            })}
        </div>
    );
}
