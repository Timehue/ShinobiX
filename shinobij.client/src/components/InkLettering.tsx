/** Headings that exist as painted brush lettering in /landing/ink. Anything else falls back to type. */
const INK_HEADINGS = new Set([
    "four-villages-at-war", "see-the-game-in-action", "a-story-for-each-village", "raise-a-pet-companion",
    "start-playing-for-free", "join-the-community-on-discord", "create-a-shinobi-and", "fight-for-your-village",
    "choose-your-village", "join-a-clan", "climb-the-rankings", "hall-of-legends", "game-guides",
]);
const INK_VERSION = "20261212";

function inkSlug(text: string) {
    return text.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
}

/**
 * A heading written with a brush. The words stay in the page for screen readers,
 * search engines and tests; the painting is what shows. Pass `lines` to stack a
 * long heading as several painted lines under one piece of text.
 */
export function InkLettering({ text, lines }: { text: string; lines?: readonly string[] }) {
    const parts = lines ?? [text];
    if (!parts.every((part) => INK_HEADINGS.has(inkSlug(part)))) return <>{text}</>;
    return (
        <>
            <span className="ink-lettering-text">{text}</span>
            {parts.map((part) => (
                <img key={part} className="ink-lettering" src={`/landing/ink/${inkSlug(part)}.webp?v=${INK_VERSION}`} alt="" decoding="async" />
            ))}
        </>
    );
}
