const headings = new Set(["Town Hall", "Mission Hall", "Bank", "Shop", "Clan Hall", "Logbook", "Story Hall", "Settings",
    "Village overview", "Village priorities", "Training Grounds", "Jutsu Training Hall", "Messages", "Jutsu Loadout", "Battle Arena", "Celestial Tower"]);
const villageLabels = new Set([
    "Battle Arena", "Story Hall", "Town Hall", "Bank", "Shop", "Clan Hall", "Hospital", "Mission Hall",
    "Noodle Den", "Tavern", "Stat Training", "Jutsu Training", "World Map", "Pet Home", "Home", "Card Hall",
]);

/** Separate, heavier brushwork keeps the small village labels readable on a phone. */
export function GameLettering({ text, compact = false }: { text: string; compact?: boolean }) {
    if (!(compact ? villageLabels : headings).has(text)) return <>{text}</>;
    const slug = text.toLowerCase().replaceAll(" ", "-");
    const variant = text === "Battle Arena" ? (compact ? "" : "-title") : compact && (headings.has(text) || text === "Home") ? "-small" : "";
    return (
        <>
            <span className="ink-lettering-text">{text}</span>
            <img alt="" className={compact ? "village-lettering" : "ink-lettering"}
                src={`/ui/ink/${slug}${variant}.webp`} draggable={false} />
        </>
    );
}
