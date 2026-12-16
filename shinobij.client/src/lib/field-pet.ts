import { wildSheetName } from "../../../shared/first-pact-meadows";
import { journeyArt, wildlifeDirectory } from "../screens/first-pact/journey-art";

export function fieldPetSheet(id: string) {
    const key = wildSheetName(id);
    return journeyArt[key] ?? wildlifeDirectory + key + ".webp";
}

// Coordinates are percentages of the court. Headings run clockwise from front.
const stops = [
    [0, 14, 58, 61, 1], [28, 40, 40, 50.5, 5], [56, 65, 48, 67, 1],
    [82, 88, 64, 55, 3], [100, 100, 58, 61, 5],
];

export function courtPetPose(ms: number, training: boolean) {
    if (training) return { x: 83, y: 40, face: 6, walking: false };
    const t = ms % 26000 / 260;
    const i = stops.findIndex(stop => t <= stop[1]);
    const [start, , x, y, face] = stops[i];
    if (t >= start) return { x, y, face: face > 4 ? 7 : 1, walking: false };
    const [, end, fromX, fromY] = stops[i - 1];
    const f = (t - end) / (start - end);
    return { x: fromX + (x - fromX) * f, y: fromY + (y - fromY) * f, face, walking: true };
}
