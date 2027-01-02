import { useState, type CSSProperties } from "react";
import type { Wanderer } from "../lib/wanderers";
import { companionDurations } from "../lib/field-pet-motion";
import { fieldPetSheet } from "../lib/field-pet";
import "./road-beast-figure.css";

export function RoadBeastFigure({ art, name }: { art: NonNullable<Wanderer["roadBeastArt"]>; name: string }) {
    const [failed, setFailed] = useState(false);
    if (failed) return <img src={art.pose} alt={name} draggable={false} />;
    const [idle, walk, run] = companionDurations(art.speciesId);
    return <span className="road-beast-frame field-pet" style={{
        "--road-beast-scale": art.scale ?? 1,
        "--idle-cycle": idle + "ms",
        "--walk-cycle": walk + "ms",
        "--run-cycle": run + "ms",
    } as CSSProperties}>
        <img src={fieldPetSheet(art.speciesId)} alt={name} draggable={false} onError={() => setFailed(true)} />
    </span>;
}
