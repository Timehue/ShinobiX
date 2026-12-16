import { wildSheetName } from "../../../shared/first-pact-meadows";
import { journeyArt, wildlifeDirectory } from "../screens/first-pact/journey-art";

export function fieldPetSheet(id: string) {
    const key = wildSheetName(id);
    return journeyArt[key] ?? wildlifeDirectory + key + ".webp";
}

// Arrival and departure times are percentages of the 26-second loop.
const stops = [
    [0, 14, 58, 61], [28, 40, 40, 50.5], [56, 65, 48, 67],
    [82, 88, 64, 55], [100, 100, 58, 61],
];

export function courtPetPose(ms: number, training: boolean) {
    if (training) return { x: 83, y: 40 };
    const t = ms % 26000 / 260;
    const i = stops.findIndex(stop => t <= stop[1]);
    const [start, , x, y] = stops[i];
    if (t >= start) return { x, y };
    const [, end, fromX, fromY] = stops[i - 1];
    const f = (t - end) / (start - end);
    return { x: fromX + (x - fromX) * f, y: fromY + (y - fromY) * f };
}
