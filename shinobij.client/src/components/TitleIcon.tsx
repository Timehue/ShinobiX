import { DataIcon } from "./GameArtIcon";

const ornaments = new URL("../assets/avatar-banners.svg", import.meta.url).href;

// Keep the stored choices intact. A title charm needs to read at 16px.
const charms = new Map([
    ["\u2694", "swords"], ["\u{1F319}", "moon"], ["\u{1F525}", "fire"], ["\u2744", "snow"],
    ["\u{1F343}", "leaf"], ["\u{1F451}", "crown"], ["\u{1F43A}", "wolf"], ["\u2B50", "star"],
]);

export function TitleIcon({ value }: { value?: string | null }) {
    if (!value) return null;
    const charm = charms.get(value.replaceAll("\uFE0F", ""));
    if (!charm) return <DataIcon value={value} size={16} />;
    return (
        <svg width="16" height="16" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
            <use href={ornaments + "#title-" + charm} />
        </svg>
    );
}
