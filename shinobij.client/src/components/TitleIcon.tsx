import { DataIcon } from "./GameArtIcon";
import { GameIcon, type GameIconName } from "./icons/GameIcon";

const symbols = new Map<string, GameIconName>([
    ["🌙", "moon"], ["🍃", "leaf"], ["❄", "snow"], ["⭐", "sparkle"], ["🐺", "paw"],
]);

export function TitleIcon({ value }: { value?: string | null }) {
    if (!value) return null;
    const name = symbols.get(value.replaceAll("\uFE0F", ""));
    return name ? <GameIcon name={name} size={16} /> : <DataIcon value={value} size={16} />;
}
