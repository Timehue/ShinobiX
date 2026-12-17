import type { CSSProperties } from "react";
import { CreatorWeatherLayer, type CreatorPanelWeather } from "./CreatorPanelSelect";

/** The bloodline's element as it shows on the ground at the shinobi's feet. */
export type CreatorSceneElement = "blood" | "lava" | "shadow" | "iron";

const ART_VERSION = "?v=20261211e";

/**
 * The preview step's picture of the choices so far: the chosen shinobi standing
 * in the chosen village, in that village's weather, with the chosen bloodline's
 * element on the ground under their feet.
 */
export function CreatorPreviewScene({ villageArt, villageWeather, accent, figure, element, elementHaze, village, bloodline, combatType }: {
    villageArt: string;
    villageWeather?: { art: string; motion: CreatorPanelWeather };
    /** The bloodline's accent colour, for the rule under the name. */
    accent: string;
    figure: "one" | "two";
    element: CreatorSceneElement;
    /** A tiling haze in the bloodline's colour that drifts along the ground. */
    elementHaze?: string;
    village: string;
    bloodline: string;
    combatType: string;
}) {
    const valley = villageWeather?.motion === "smoke";
    return (
        <div className={`cc-scene is-${element}`} style={{ "--cc-scene-accent": accent } as CSSProperties}>
            <svg className="cc-panel-defs" width="0" height="0" aria-hidden="true" focusable="false">
                {/* Bends the element so tendrils, smoke and ink keep moving. */}
                <filter id="cc-scene-warp" x="-8%" y="-8%" width="116%" height="116%">
                    <feTurbulence type="fractalNoise" baseFrequency="0.012 0.02" numOctaves="2" seed="7" result="noise">
                        <animate attributeName="baseFrequency" dur="9s" values="0.012 0.02;0.018 0.014;0.012 0.02" repeatCount="indefinite" />
                    </feTurbulence>
                    <feDisplacementMap in="SourceGraphic" in2="noise" scale="14" xChannelSelector="R" yChannelSelector="G" />
                </filter>
            </svg>
            <span className="cc-scene-art" aria-hidden="true">
                <span className="cc-scene-bg" style={{ backgroundImage: `url("${villageArt}")` }} />
                {/* Keep Moonshadow's moving air behind the shinobi. The ink and
                    elemental art at their feet sit in front of the same mist. */}
                {valley ? <CreatorWeatherLayer weather={villageWeather} /> :
                    elementHaze && <span className="cc-scene-haze" style={{ backgroundImage: `url("${elementHaze}")` }} />}
                {element === "shadow" && <span className="cc-scene-ink" style={{ backgroundImage: `url("/creator/fx/shadow.webp${ART_VERSION}")` }} />}
                <span className="cc-scene-element-wrap">
                    <img className="cc-scene-element" src={`/creator/preview/el-${element}.webp${ART_VERSION}`} alt="" />
                </span>
                {element === "blood" && <img className="cc-scene-pool" src={`/creator/preview/el-blood-pool.webp${ART_VERSION}`} alt="" />}
                <img className="cc-scene-figure" src={`/creator/preview/${figure}.webp${ART_VERSION}`} alt="" />
                {!valley && <CreatorWeatherLayer weather={villageWeather} />}
            </span>
            <div className="cc-scene-title">
                <span className="cc-scene-rank">Academy student</span>
                <strong>{village}</strong>
                <span className="cc-scene-line">{bloodline} · {combatType}</span>
            </div>
        </div>
    );
}
