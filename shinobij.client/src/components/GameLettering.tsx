import { useState } from "react";

const headings = new Set(["Town Hall", "Mission Hall", "Bank", "Shop", "Clan Hall", "Logbook", "Story Hall", "Settings",
    "Village overview", "Village priorities", "Training Grounds", "Jutsu Training Hall", "Messages", "Jutsu Loadout", "Battle Arena", "Celestial Tower",
    "Weekly Boss", "Arena District", "Hall of Legends", "Premium Shop", "Shinobi Council Hall", "Grand Marketplace",
    "Battle Towers", "Endless Tower", "Echoes of War", "Pet Colosseum", "The Colosseum", "Pet Yard",
    "Users", "Village War", "Sector War Map", "The Catacombs", "Shinobi Outpost", "Your Companions",
    "Bloodline Awakening", "Sunscar Festival", "The Fourfold Breach", "The Hollow Gate Reckoning",
    "A Place to Rest", "A New Generation",
]);
const villageLabels = new Set([
    "Battle Arena", "Story Hall", "Town Hall", "Bank", "Shop", "Clan Hall", "Hospital", "Mission Hall",
    "Noodle Den", "Tavern", "Stat Training", "Jutsu Training", "World Map", "Pet Home", "Home", "Card Hall",
]);

/** Separate, heavier brushwork keeps the small village labels readable on a phone. */
export function GameLettering({ text, compact = false }: { text: string; compact?: boolean }) {
    const [unavailable, setUnavailable] = useState("");
    // Reuse the painted name where the facility's village is already in the
    // eyebrow. The full heading stays available for assistive technology.
    const label = compact ? text
        : text.endsWith(" Tavern") ? "Tavern"
        : text.endsWith(" Hospital") ? "Hospital"
        : text;
    if (!(compact ? villageLabels : headings).has(label)
        && (compact || !["Hospital", "Tavern", "Noodle Den"].includes(label))) return <>{text}</>;
    const slug = label.toLowerCase().replaceAll(" ", "-");
    const variant = text === "Battle Arena" ? (compact ? "" : "-title") : compact && (headings.has(text) || text === "Home") ? "-small" : "";
    const source = `/ui/ink/${slug}${variant}.webp`;
    if (source === unavailable) return <>{text}</>;
    return (
        <>
            <span className="ink-lettering-text">{text}</span>
            <img alt="" className={compact ? "village-lettering" : "ink-lettering"}
                src={source} onError={() => setUnavailable(source)} draggable={false} />
        </>
    );
}
