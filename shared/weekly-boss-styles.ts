/** The tracker and both fight engines describe the same sealed techniques. */
const styles = [
    { id: "ashen-dragon", school: "Ninjutsu", element: "Fire", signature: "Cinder Breath",
        range: 4, effect: { name: "Push", amount: 2 }, tell: "pushes you away", radius: 2 },
    { id: "moonshadow-oni", school: "Taijutsu", element: "Earth", signature: "Moonfall Crush",
        range: 2, effect: { name: "Pull", amount: 2 }, tell: "drags you into melee", radius: 2 },
    { id: "frostfang-warlord", school: "Bukijutsu", element: "Water", signature: "Glacier Fang",
        range: 3, effect: { name: "Decrease Damage Given", percent: 15 }, tell: "weakens your attacks", radius: 1 },
    { id: "stormveil-beast", school: "Ninjutsu", element: "Lightning", signature: "Thunderjaw",
        range: 3, effect: { name: "Increase Damage Taken", percent: 15 }, tell: "makes you take more damage", radius: 2 },
    { id: "deathsgate-revenant", school: "Genjutsu", element: "Wind", signature: "Last Whisper",
        range: 4, effect: { name: "Wound", percent: 20 }, tell: "wounds its target", radius: 1 },
] as const;

export const AWAKEN_ROUND = 7;
export const TEMPEST_ROUND = 14;
export function weeklyStyle(id: string) {
    return styles.find(style => style.id === id);
}
