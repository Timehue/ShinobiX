import type { Character } from "../types/character";
import { PlayerTitle } from "./PlayerTitle";

type Props = {
    character: Character;
    includeLegacy: boolean;
    busy: boolean;
    onEquip: (title: string) => Promise<void>;
};

export function EarnedTitles({ character, includeLegacy, busy, onEquip }: Props) {
    const groups = [
        { name: "Earned Titles", titles: character.earnedTitles },
        { name: "Shinobi Journey Honors", titles: character.serverTitles },
        { name: "Legacy Titles", titles: includeLegacy ? character.legacy?.titles : undefined },
    ];
    const seen = new Set<string>();
    return groups.map(group => {
        const choices = group.titles?.filter(title => {
            if (!title || seen.has(title)) return false;
            seen.add(title);
            return true;
        });
        if (!choices?.length) return null;
        return (
            <section key={group.name} className="earned-titles" aria-label={group.name}>
                <p className="act-label">{group.name}</p>
                <div>
                    {choices.map(title => {
                        const wearing = character.customTitle === title;
                        return (
                            <button type="button" key={title} onClick={() => void onEquip(title)}
                                disabled={busy || wearing} aria-pressed={wearing}
                                title={wearing ? "Currently worn" : `Wear “${title}” for free`}>
                                <PlayerTitle title={title} styleId={character.customTitleStyle} icon={character.customTitleIcon} />
                                {wearing && <small>Wearing</small>}
                            </button>
                        );
                    })}
                </div>
            </section>
        );
    });
}
