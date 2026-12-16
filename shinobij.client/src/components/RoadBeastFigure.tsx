import { useState, type CSSProperties } from "react";
import type { Wanderer } from "../lib/wanderers";
import { hasRearIdle, idleFrameMs, petGait } from "../lib/field-pet-motion";
import { fieldPetSheet } from "../lib/field-pet";
import "./road-beast-figure.css";

export function RoadBeastFigure({ art, name }: { art: NonNullable<Wanderer["roadBeastArt"]>; name: string }) {
    const [failed, setFailed] = useState(false);
    if (failed) return <img src={art.pose} alt={name} draggable={false} />;
    const gait = petGait(art.speciesId);
    return <span className="road-beast-frame field-pet" data-rear-idle={hasRearIdle(art.speciesId)} style={{
        "--road-beast-scale": art.scale ?? 1,
        "--idle-cycle": idleFrameMs * 4 + "ms",
        "--travel-cycle": gait.step * 4 + "ms",
        "--pet-lift": -gait.lift * 100 + "%",
    } as CSSProperties}>
        <img src={fieldPetSheet(art.speciesId)} alt={name} draggable={false} onError={() => setFailed(true)} />
    </span>;
}
