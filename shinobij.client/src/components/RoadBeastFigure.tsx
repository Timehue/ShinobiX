import { useState, type CSSProperties } from "react";
import type { Wanderer } from "../lib/wanderers";
import { fieldPetSheet } from "../lib/field-pet";
import "./road-beast-figure.css";

export function RoadBeastFigure({ art, name }: { art: NonNullable<Wanderer["roadBeastArt"]>; name: string }) {
    const [failed, setFailed] = useState(0);
    if (!art.atlas || failed > 1) return <img src={art.pose} alt={name} draggable={false} />;
    return <span className={failed ? "road-beast-frame" : "road-beast-frame field-pet"} style={art.scale ? { ["--road-beast-scale"]: art.scale } as CSSProperties : undefined}>
        <img src={failed ? art.atlas : fieldPetSheet(art.speciesId)} alt={name} draggable={false} onError={() => setFailed(failed + 1)} />
    </span>;
}
